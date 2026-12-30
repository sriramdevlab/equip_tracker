import json
import pytest
from fastapi import HTTPException
from backend import equipment_chat as chat


def test_only_supported_numbers_and_records(monkeypatch):
    facts={"life":"Remaining rated life: 17.00 h"}
    turn=chat.Conversation(question="What is left?")
    for keys, expected in [(["life"],facts["life"]),(["private"],chat.UNKNOWN),([],chat.UNKNOWN)]:
        monkeypatch.setattr(chat.ollama,"chat",lambda *a,**kw:{"content":json.dumps(
            dict(answer="999 hours",sources=keys))})
        assert chat.respond(turn,facts)["answer"]==expected


def test_reassigned_while_generating(monkeypatch):
    monkeypatch.setattr(chat,"retrieve",lambda *a:({},None,"first"))
    monkeypatch.setattr(chat,"respond",lambda *a:dict(answer="old"))
    monkeypatch.setattr(chat.portfolio,"current",lambda *a:dict(customer="other",revision="new"))
    with pytest.raises(HTTPException) as err:
        chat.chat(("demo","a","customer"),"f","m",chat.Conversation(question="Life?"),None)
    assert err.value.status_code==404


def test_change_topic_and_follow_up(monkeypatch):
    facts={"life":"880 h", "health":"87%"}
    def reply(client, messages, schema):
        assert "880" not in messages[0]["content"]
        if "health score" in json.loads(messages[1]["content"])["latest_question"]:
            assert not json.loads(messages[1]["content"])["history"]
        return {"content":json.dumps({"answer":"87%","sources":["health"]})}
    monkeypatch.setattr(chat.ollama,"chat",reply)
    turn=chat.Conversation(question="What is my health score?",previous=["Life?"],replies=["880 h"])
    assert chat.respond(turn,facts)["answer"]=="87%"
    follow=chat.Conversation(question="How is that calculated?",previous=["Life?",turn.question])
    assert chat.respond(follow,facts)["answer"]==chat.GUIDE["health"]

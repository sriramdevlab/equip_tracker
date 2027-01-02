import pytest
from fastapi import HTTPException
from backend import forecast_demo as demo


def test_forecast_is_causal_and_scoped(monkeypatch):
    # A minimal network passing the current TP2 through both ReLU layers.
    model = dict(center=[0]*35, scale=[1]*35, weights=[
        [[1]+[0]*34], [0], [[1]], [0], [[1],[1],[1]], [0]*3],
        std=[1]*3,mean=[0]*3,backtest={},report={"train":100})
    data = dict(date="2020-08-31",slots=[30],series=[[i]*5 for i in range(61)],models={"15":model})
    monkeypatch.setattr(demo,"bundle",lambda:data)
    user = ("demo","reader","demo")
    result=demo.forecast(a=user)
    assert "observed" not in result and "weights" not in result
    assert result["prediction"]==[30,30,30]
    data["series"][45]=[99]*5
    revealed=demo.forecast(reveal=True,a=user)
    assert revealed["prediction"]==result["prediction"]
    assert revealed["observed"][-1]==[99]*3
    model["mean"][2] = -31
    limited=demo.forecast(a=user)
    assert limited["currentFloored"] and limited["prediction"][2]==0
    for role in ("customer","dealer","financier","developer"):
        with pytest.raises(HTTPException) as ex:
            demo.forecast(a=("demo","u",role))
        assert ex.value.status_code==403
    for args in (dict(slot=-1),dict(slot=1),dict(minutes=60)):
        with pytest.raises(HTTPException) as ex:
            demo.forecast(a=user,**args)
        assert ex.value.status_code==422

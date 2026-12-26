"""Run from repo root against the configured LAN broker, before starting Linux."""
import pathlib, tempfile, subprocess, time, sqlite3
with tempfile.TemporaryDirectory() as folder:
    root=pathlib.Path(folder)
    subprocess.run(['tar','xzf','cnc-simulator.tar.gz','-C',folder],check=True)
    (root/'.venv').symlink_to(pathlib.Path('.venv').resolve())
    start=int(time.time())
    proc=subprocess.Popen(['bash','start-linux.sh'],cwd=folder)
    try:
        for _ in range(15):
            time.sleep(1)
            with sqlite3.connect('monitor.db') as db:
                n=db.execute("select count(distinct machine) from monitoring where kind='telemetry' and ts>=?",(start,)).fetchone()[0]
            if n==6: break
        assert n==6, n
        print('Received six machines over TLS')
    finally:
        proc.terminate()
        proc.wait()

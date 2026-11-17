"""Generates narration audio per beat with edge-tts and writes durations.json.
Usage: <venv>/bin/python demo-video/tts.py demo-video/script.json demo-video/out/audio
"""
import asyncio, json, subprocess, sys, pathlib
import edge_tts

script = json.load(open(sys.argv[1]))
out = pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)

def duration(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)]).strip())

async def main():
    durations = {}
    for scene in script["scenes"]:
        durations[scene["id"]] = []
        for i, text in enumerate(scene["beats"]):
            p = out / f"{scene['id']}-{i}.mp3"
            if not p.exists():
                await edge_tts.Communicate(text, script["voice"], rate=script.get("rate", "+0%")).save(str(p))
            durations[scene["id"]].append(round(duration(p), 3))
    json.dump(durations, open(out / "durations.json", "w"), indent=1)
    print("total narration seconds:", round(sum(sum(v) for v in durations.values()), 1))

asyncio.run(main())

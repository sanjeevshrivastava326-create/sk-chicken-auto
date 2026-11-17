// Builds the final MP4 from recorded frames + narration.
// Usage: node demo-video/assemble.mjs [output.mp4]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { chromium } from "playwright";

const OUT = "demo-video/out";
const script = JSON.parse(readFileSync("demo-video/script.json", "utf8"));
const final = process.argv[2] ?? join(OUT, "SK-Chicken-Walkthrough.mp4");
const ff = (args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
mkdirSync(join(OUT, "scenes"), { recursive: true });

// Branded backdrop for the phone-sized scenes.
const bg = join(OUT, "phone-bg.png");
if (!existsSync(bg)) {
  const logo = readFileSync("public/brand/sk-chicken-logo.jpg").toString("base64");
  const b = await chromium.launch({ channel: "chrome" });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.setContent(`<body style="margin:0;height:100vh;background:radial-gradient(1100px 700px at 25% 30%,#fff7ed,#f1e6d6 60%,#e7d6bf);
    font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:space-between;padding:0 120px;box-sizing:border-box">
    <div style="width:520px"><img src="data:image/jpeg;base64,${logo}" style="width:110px;border-radius:24px;box-shadow:0 12px 30px rgba(0,0,0,.15)">
    <h1 style="font-size:54px;margin:26px 0 8px;color:#1c1917">On the phone</h1>
    <p style="font-size:26px;color:#57534e;margin:0;line-height:1.4">Works in any mobile browser.<br>No app to install.</p></div>
    <div style="width:520px"></div></body>`);
  await p.screenshot({ path: bg });
  await b.close();
}

const parts = [];
for (const sc of script.scenes) {
  const dir = join(OUT, "frames", sc.id);
  if (!existsSync(join(dir, "meta.json"))) {
    console.warn("skip (not recorded):", sc.id);
    continue;
  }
  const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"));
  const ts = meta.frames;
  const start = ts[0];
  // Scene length: last frame + hold, but never shorter than the last beat's audio.
  const durations = JSON.parse(readFileSync(join(OUT, "audio", "durations.json"), "utf8"))[sc.id];
  const lastBeatEnd = Math.max(0, ...meta.beats.map((b) => meta.t0 + b.at - start + durations[b.i]));
  const length = Math.max(ts[ts.length - 1] - start + 0.5, lastBeatEnd + 0.8);
  let list = "";
  ts.forEach((t, i) => {
    const d = (i + 1 < ts.length ? ts[i + 1] : start + length) - t;
    list += `file '${String(i).padStart(6, "0")}.jpg'\nduration ${Math.max(d, 0.001).toFixed(4)}\n`;
  });
  list += `file '${String(ts.length - 1).padStart(6, "0")}.jpg'\n`;
  writeFileSync(join(dir, "list.txt"), list);

  const inputs = ["-f", "concat", "-safe", "0", "-i", join(dir, "list.txt")];
  let filter;
  if (meta.mobile) {
    inputs.push("-loop", "1", "-i", bg);
    filter = `[0:v]scale=-2:980:flags=lanczos,format=yuv420p[ph];[1:v]scale=1920:1080[bg];[bg][ph]overlay=x=(W-w)/2+330:y=(H-h)/2:shortest=1,fps=30,format=yuv420p[v0]`;
  } else filter = `[0:v]scale=1920:1080:flags=lanczos,fps=30,format=yuv420p[v0]`;
  const fadeOut = Math.max(0, length - 0.4).toFixed(2);
  filter += `;[v0]fade=t=in:st=0:d=0.35,fade=t=out:st=${fadeOut}:d=0.4[v]`;
  // narration beats
  const audioIdx = [];
  for (const b of meta.beats) {
    inputs.push("-i", join(OUT, "audio", `${sc.id}-${b.i}.mp3`));
    audioIdx.push({ idx: (meta.mobile ? 2 : 1) + audioIdx.length, delay: Math.max(0, Math.round((meta.t0 + b.at - start) * 1000)) });
  }
  if (audioIdx.length) {
    filter += ";" + audioIdx.map((a, k) => `[${a.idx}:a]aresample=48000,adelay=${a.delay}|${a.delay}[a${k}]`).join(";");
    filter += ";" + audioIdx.map((_, k) => `[a${k}]`).join("") + `amix=inputs=${audioIdx.length}:normalize=0,apad[a]`;
  } else filter += ";anullsrc=r=48000:cl=stereo[a]";
  const outFile = join(OUT, "scenes", sc.id + ".mp4");
  ff([...inputs, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", "-t", length.toFixed(2),
    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", outFile]);
  console.log("scene", sc.id, length.toFixed(1) + "s");
  parts.push(outFile);
}
writeFileSync(join(OUT, "scenes", "concat.txt"), parts.map((p) => `file '${p.replace(OUT + "/scenes/", "")}'`).join("\n"));
ff(["-f", "concat", "-safe", "0", "-i", join(OUT, "scenes", "concat.txt"), "-c", "copy", "-movflags", "+faststart", final]);
const secs = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", final]).toString().trim();
console.log("final:", final, Math.round(secs) + "s");

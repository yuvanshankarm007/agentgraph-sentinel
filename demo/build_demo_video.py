import asyncio
import json
import os
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import edge_tts
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright

import imageio_ffmpeg

ROOT_DIR = Path(__file__).resolve().parent.parent
DEMO_DIR = Path(__file__).resolve().parent
BUILD_DIR = DEMO_DIR / "_build"
OUT_VIDEO = DEMO_DIR / "AgentGraph_Sentinel_Demo.mp4"
APP_URL = "http://localhost:5179/"

FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()

WIDTH = 1920
HEIGHT = 1080
FPS = 30
VOICE = "en-US-AndrewNeural"

SCENES = [
    {
        "id": "01_intro",
        "kind": "card",
        "chapter": "01 / INTRO",
        "caption": "AgentGraph Sentinel — Tenet 1 Compiler, Security Shield & Browser Runtime",
        "voiceover": (
            "AI agents shouldn't stay locked inside private servers. "
            "Meet AgentGraph Sentinel: an open-source Tenet One compiler, security shield, "
            "and in-browser runtime built for the Open Agentic Web Challenge."
        ),
    },
    {
        "id": "02_build",
        "kind": "live",
        "chapter": "02 / BUILD & CONVERT",
        "caption": "Describe an agent team in plain English or convert ADK, CrewAI, LangGraph & HOCON",
        "voiceover": (
            "Describe any agent team in plain English, or import Google ADK, CrewAI, LangGraph, or Neuro SAN HOCON. "
            "Sentinel compiles it instantaneously in your browser into portable MVP Profile zero-point-three JSON, "
            "an A2A Agent Card, and runnable Google ADK Python."
        ),
    },
    {
        "id": "03_verify_autofix",
        "kind": "live",
        "chapter": "03 / VERIFY & AUTO-FIX",
        "caption": "Fail-closed security audit, 1-click Auto-Fix, and Token Efficiency Optimizer",
        "voiceover": (
            "Before a single LLM token runs, AgentWebShield checks DAG acyclicity, untrusted peer prompt injections, "
            "finite bounds, and deny-by-default sly-data boundaries. Watch a rogue peer with cycles and credential "
            "exfiltration fail closed, heal in one click, and optimize token efficiency."
        ),
    },
    {
        "id": "04_reasoning_ecdsa",
        "kind": "live",
        "chapter": "04 / ToT · ReAct · ECDSA P-256",
        "caption": "Tree-of-Thoughts branch pruning, ReAct trace, and 1-byte ECDSA tamper detection",
        "voiceover": (
            "Every network can be audited through Tree-of-Thoughts branch search and ReAct verification, "
            "then cryptographically signed in-browser with WebCrypto ECDSA P-256, "
            "rejecting even a single-byte tamper."
        ),
    },
    {
        "id": "05_runtime",
        "kind": "live",
        "chapter": "05 / BROWSER RUNTIME & PRIVACY",
        "caption": "Consent-gated peer execution with sly_data & BYOK key isolation",
        "voiceover": (
            "In Test Run, agents execute directly inside your browser—keyless or via Mozilla Otari BYOK. "
            "Cross-origin peer hops require explicit user consent, and our privacy firewall guarantees "
            "private budgets and API keys never leave your browser."
        ),
    },
    {
        "id": "06_outro",
        "kind": "card",
        "chapter": "06 / DEPLOY ANYWHERE",
        "caption": "1-Click 9-File Static .zip Export · 14/14 Tests · Zero Server Required",
        "voiceover": (
            "Export a complete nine-file static site zip in one click and deploy anywhere. "
            "AgentGraph Sentinel: making the Open Agentic Web portable, verifiable, and safe by default."
        ),
    },
]


def load_font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont:
    candidates = []
    if mono:
        candidates = [
            r"C:\Windows\Fonts\consolab.ttf" if bold else r"C:\Windows\Fonts\consola.ttf",
            r"C:\Windows\Fonts\lucon.ttf",
        ]
    elif bold:
        candidates = [
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
        ]
    else:
        candidates = [
            r"C:\Windows\Fonts\segoeui.ttf",
            r"C:\Windows\Fonts\arial.ttf",
        ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def make_gradient_bg() -> Image.Image:
    img = Image.new("RGB", (WIDTH, HEIGHT), (6, 9, 17))
    draw = ImageDraw.Draw(img)
    # Subtle top-left emerald & top-right cyan ambient bands
    for y in range(HEIGHT):
        t = y / HEIGHT
        r = int(6 + 6 * (1 - t))
        g = int(10 + 18 * (1 - t) * 0.6)
        b = int(19 + 20 * (1 - t) * 0.7)
        draw.line([(0, y), (WIDTH, y)], fill=(r, g, b))
    # Blueprint grid dots
    for gx in range(40, WIDTH, 48):
        for gy in range(40, HEIGHT, 48):
            draw.ellipse([gx - 1, gy - 1, gx + 1, gy + 1], fill=(35, 50, 75))
    return img


def render_intro_card(path: Path) -> None:
    img = make_gradient_bg()
    draw = ImageDraw.Draw(img)

    f_badge = load_font(24, bold=True, mono=True)
    f_title = load_font(86, bold=True)
    f_sub = load_font(34, bold=False)
    f_pill = load_font(24, bold=True)

    # Top pill (dynamically sized to text)
    top_text = "COGNIZANT OPEN AGENTIC WEB · TENET 1"
    top_w = int(draw.textlength(top_text, font=f_badge))
    draw.rounded_rectangle([130, 195, 130 + top_w + 64, 250], radius=27, fill=(10, 46, 39), outline=(16, 185, 129), width=2)
    draw.text((162, 209), top_text, font=f_badge, fill=(110, 231, 183))

    # Main Title
    draw.text((130, 290), "AgentGraph Sentinel", font=f_title, fill=(248, 250, 252))
    draw.text(
        (130, 410),
        "Portable Multi-Agent Compiler, Security Firewall & In-Browser Runtime",
        font=f_sub,
        fill=(148, 163, 184),
    )

    # Architecture pipeline boxes
    steps = [
        ("1. BUILD", "NL / ADK / CrewAI / LangGraph / HOCON", (16, 185, 129)),
        ("2. VERIFY", "AgentWebShield · ToT · ReAct · ECDSA P-256", (34, 211, 238)),
        ("3. RUN", "Browser Sandbox · Consent Gate · sly_data Guard", (167, 139, 250)),
    ]
    x = 130
    for title, desc, color in steps:
        draw.rounded_rectangle([x, 535, x + 530, 695], radius=18, fill=(13, 20, 34), outline=color, width=2)
        draw.text((x + 28, 565), title, font=load_font(28, bold=True, mono=True), fill=color)
        draw.text((x + 28, 618), desc, font=load_font(21), fill=(226, 232, 240))
        x += 565

    # Bottom conformance badge (dynamically sized to text)
    bot_text = "MVP Profile 0.3 Compliant  ·  Mozilla Otari BYOK & Zero-Key Mode  ·  100% Client-Side"
    bot_w = int(draw.textlength(bot_text, font=f_pill))
    draw.rounded_rectangle([130, 770, 130 + bot_w + 64, 830], radius=14, fill=(15, 23, 42), outline=(51, 65, 85), width=2)
    draw.text((162, 786), bot_text, font=f_pill, fill=(203, 213, 225))

    img.save(path)


def render_outro_card(path: Path) -> None:
    img = make_gradient_bg()
    draw = ImageDraw.Draw(img)

    f_title = load_font(76, bold=True)
    f_sub = load_font(34)
    f_card_t = load_font(28, bold=True)
    f_card_b = load_font(22, mono=True)

    draw.text((140, 210), "Ready for the Open Agentic Web", font=f_title, fill=(248, 250, 252))
    draw.text(
        (140, 315),
        "Portable · Cryptographically Verifiable · Privacy-Isolated by Default",
        font=f_sub,
        fill=(110, 231, 183),
    )

    stats = [
        ("9-File Static .zip", "index.html · agent-manifest.json\n.network.json · .hocon · adk_agent.py\n.well-known/* · vercel.json"),
        ("14 / 14 Tests Passing", "Deterministic Vitest suite\nSpec §6 Interop Gate\npass^3 Parity Verification"),
        ("Zero-Server Hosting", "Deploy straight to Vercel,\nGitHub Pages, Cloudflare Pages,\nor Netlify Drop with CORS"),
    ]
    x = 140
    for title, body in stats:
        draw.rounded_rectangle([x, 430, x + 515, 675], radius=18, fill=(13, 20, 34), outline=(16, 185, 129), width=2)
        draw.text((x + 28, 460), title, font=f_card_t, fill=(248, 250, 252))
        draw.multiline_text((x + 28, 515), body, font=f_card_b, fill=(148, 163, 184), spacing=10)
        x += 555

    f_outro_pill = load_font(26, bold=True)
    outro_text = "AgentGraph Sentinel  ·  Open-Source Submission for Cognizant Open Agentic Web Challenge"
    outro_w = int(draw.textlength(outro_text, font=f_outro_pill))
    draw.rounded_rectangle([140, 750, 140 + outro_w + 72, 825], radius=14, fill=(10, 46, 39), outline=(16, 185, 129), width=2)
    draw.text((176, 772), outro_text, font=f_outro_pill, fill=(236, 253, 245))

    img.save(path)


def render_overlay_png(chapter: str, caption: str, out_path: Path) -> None:
    """1920x1080 RGBA HUD overlay with solid opaque lower-third bar & dynamically sized chapter pill."""
    overlay = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    f_chap = load_font(19, bold=True, mono=True)
    f_cap = load_font(25, bold=True)

    # Solid opaque dark lower-third bar so underlying page text never bleeds through
    bar_y1, bar_y2 = HEIGHT - 84, HEIGHT - 16
    draw.rounded_rectangle(
        [44, bar_y1, WIDTH - 44, bar_y2],
        radius=15,
        fill=(8, 13, 24, 252),
        outline=(16, 185, 129, 235),
        width=2,
    )
    chap_text_w = int(draw.textlength(chapter, font=f_chap))
    chap_w = chap_text_w + 36
    draw.rounded_rectangle(
        [60, bar_y1 + 11, 60 + chap_w, bar_y2 - 11],
        radius=10,
        fill=(12, 54, 44, 255),
        outline=(16, 185, 129, 255),
        width=2,
    )
    draw.text((78, bar_y1 + 21), chapter, font=f_chap, fill=(110, 231, 183, 255))
    draw.text((60 + chap_w + 22, bar_y1 + 18), caption, font=f_cap, fill=(241, 245, 249, 255))

    overlay.save(out_path)


def run_cmd(args: list[str]) -> str:
    proc = subprocess.run(args, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"Command failed ({proc.returncode}): {' '.join(args)}\n{proc.stderr}")
    return proc.stdout + proc.stderr


def get_audio_duration(audio_path: Path) -> float:
    # Convert to wav or query via ffmpeg stderr
    proc = subprocess.run([FFMPEG_EXE, "-i", str(audio_path)], capture_output=True, text=True)
    for line in proc.stderr.splitlines():
        if "Duration:" in line:
            part = line.split("Duration:")[1].split(",")[0].strip()
            h, m, s = part.split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
    raise RuntimeError(f"Could not read duration for {audio_path}")


async def generate_all_tts() -> dict[str, tuple[Path, float]]:
    results: dict[str, tuple[Path, float]] = {}
    for sc in SCENES:
        mp3_path = BUILD_DIR / f"{sc['id']}.mp3"
        comm = edge_tts.Communicate(sc["voiceover"], VOICE, rate="+8%")
        await comm.save(str(mp3_path))
        dur = get_audio_duration(mp3_path)
        results[sc["id"]] = (mp3_path, dur)
        print(f"[TTS] {sc['id']}: {dur:.2f}s")
    return results


async def smooth_type(page, selector: str, text: str, delay_ms: int = 22) -> None:
    loc = page.locator(selector)
    await loc.click()
    await loc.fill("")
    await loc.type(text, delay=delay_ms)


async def record_live_scene(scene_id: str, min_duration: float) -> Path:
    raw_dir = BUILD_DIR / f"pw_{scene_id}_{int(asyncio.get_running_loop().time())}"
    raw_dir.mkdir(parents=True, exist_ok=True)

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            viewport={"width": WIDTH, "height": HEIGHT},
            record_video_dir=str(raw_dir),
            record_video_size={"width": WIDTH, "height": HEIGHT},
        )
        page = await context.new_page()
        start_t = asyncio.get_running_loop().time()

        await page.goto(APP_URL, wait_until="networkidle")
        await page.wait_for_timeout(600)

        if scene_id == "02_build":
            # Type NL prompt & click Generate
            await smooth_type(
                page,
                'input[aria-label="Describe an agent network to generate"]',
                "Build a medical triage network with drug check MCP and pharmacy peer without leaking patient ID",
                delay_ms=16,
            )
            await page.wait_for_timeout(350)
            await page.get_by_role("button", name="Generate").click()
            await page.wait_for_timeout(1600)

            # Click visual agent pill to highlight
            await page.locator(".file-tab", has_text="clinical_verifier").click()
            await page.wait_for_timeout(1100)

            # Cycle through output tabs (agent-manifest.json, adk_agent.py, .hocon)
            await page.locator(".file-tab", has_text="agent-manifest.json").click()
            await page.wait_for_timeout(1400)
            await page.locator(".file-tab", has_text="adk_agent.py").click()
            await page.wait_for_timeout(1600)
            await page.locator(".file-tab", has_text=".hocon").click()
            await page.wait_for_timeout(1400)

        elif scene_id == "03_verify_autofix":
            await page.get_by_role("button", name="2. Verify").click()
            await page.wait_for_timeout(1800)

            # Load Adversarial Rogue Peer to trigger fail-closed banner
            await page.select_option("#preset-select", "adversarial-rogue")
            await page.wait_for_timeout(2400)

            # Click 1-click Auto-Fix!
            await page.get_by_role("button", name="Fix Issues Automatically").click()
            await page.wait_for_timeout(2200)

            # Switch to Neuro SAN HOCON & optimize efficiency
            await page.select_option("#preset-select", "neuro-san-hocon")
            await page.wait_for_timeout(1500)
            opt_btn = page.get_by_role("button", name="Optimize", exact=True)
            if await opt_btn.count() > 0:
                await opt_btn.click()
                await page.wait_for_timeout(1800)

        elif scene_id == "04_reasoning_ecdsa":
            await page.get_by_role("button", name="2. Verify").click()
            await page.wait_for_timeout(600)

            # Open Reasoning Analysis (ToT, ReAct, CoT)
            await page.locator("summary", has_text="Advanced: Reasoning Analysis").click()
            await page.wait_for_timeout(1200)
            await page.evaluate("window.scrollBy({ top: 380, behavior: 'smooth' })")
            await page.wait_for_timeout(1600)
            await page.locator(".file-tab", has_text="ReAct Trace").click()
            await page.wait_for_timeout(1600)

            # Open Security & ECDSA Signing drawer
            await page.locator("summary", has_text="Advanced: Simulate Security Attacks").click()
            await page.wait_for_timeout(900)
            await page.evaluate("window.scrollBy({ top: 520, behavior: 'smooth' })")
            await page.wait_for_timeout(900)

            await page.get_by_role("button", name="Sign Active Bundle (ECDSA P-256)").click()
            await page.wait_for_timeout(1800)
            await page.get_by_role("button", name="Simulate 1-Byte Tamper").click()
            await page.wait_for_timeout(2000)

        elif scene_id == "05_runtime":
            await page.get_by_role("button", name="3. Test Run").click()
            await page.wait_for_timeout(1000)

            # Show Mozilla Otari briefly then Demo Mode
            await page.locator(".file-tab", has_text="Mozilla Otari").click()
            await page.wait_for_timeout(1200)
            await page.locator(".file-tab", has_text="Demo Mode (No API Key)").click()
            await page.wait_for_timeout(800)

            # Run Network -> Consent Modal -> Allow
            await page.get_by_role("button", name="Run Network").click()
            await page.wait_for_selector("text=Allow External Request?")
            await page.wait_for_timeout(1800)
            await page.get_by_role("button", name="Allow", exact=True).click()
            await page.wait_for_timeout(2600)

            # Expand CRUSE cards gently
            cruse_summary = page.locator("summary", has_text="Structured Summary Cards")
            if await cruse_summary.count() > 0:
                await cruse_summary.click()
                await page.wait_for_timeout(1500)
                await page.evaluate("window.scrollBy({ top: 320, behavior: 'smooth' })")
                await page.wait_for_timeout(1400)

        elapsed = asyncio.get_running_loop().time() - start_t
        if elapsed < min_duration:
            await page.wait_for_timeout(int((min_duration - elapsed) * 1000))

        video_obj = page.video
        await context.close()
        await browser.close()
        webm_path = Path(await video_obj.path())
        return webm_path


def generate_ambient_pad(duration_sec: float, out_wav: Path) -> None:
    """Synthesizes a soft warm low-volume ambient chord pad in pure Python WAV."""
    import math
    import struct

    sr = 44100
    total_samples = int(duration_sec * sr)
    freqs = [130.81, 196.00, 246.94, 293.66]  # C3, G3, B3, D4 (warm Cmaj9 pad)
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        chunk = bytearray()
        for n in range(total_samples):
            t = n / sr
            fade_in = min(1.0, t / 1.5)
            fade_out = min(1.0, max(0.0, (duration_sec - t) / 2.0))
            env = 0.032 * fade_in * fade_out
            val = sum(math.sin(2 * math.pi * f * t) for f in freqs) / len(freqs)
            sample = int(max(-1.0, min(1.0, val * env)) * 32767)
            chunk.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(chunk))


async def main() -> None:
    BUILD_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Generate neural TTS per scene
    tts_map = await generate_all_tts()

    # 2. Generate static cards & per-scene HUD overlays
    intro_png = BUILD_DIR / "intro.png"
    outro_png = BUILD_DIR / "outro.png"
    render_intro_card(intro_png)
    render_outro_card(outro_png)

    segment_paths: list[Path] = []
    total_dur = 0.0

    for sc in SCENES:
        sid = sc["id"]
        audio_mp3, audio_dur = tts_map[sid]
        target_dur = round(audio_dur + 0.65, 2)
        total_dur += target_dur

        overlay_png = BUILD_DIR / f"{sid}_overlay.png"
        render_overlay_png(sc["chapter"], sc["caption"], overlay_png)

        seg_mp4 = BUILD_DIR / f"{sid}_seg.mp4"

        if sc["kind"] == "card":
            src_png = intro_png if sid == "01_intro" else outro_png
            run_cmd([
                FFMPEG_EXE, "-y",
                "-loop", "1", "-t", str(target_dur), "-i", str(src_png),
                "-i", str(audio_mp3),
                "-filter_complex",
                f"[0:v]fps={FPS},scale={WIDTH}:{HEIGHT},fade=t=in:st=0:d=0.45,fade=t=out:st={max(0, target_dur-0.45):.2f}:d=0.45[v];"
                f"[1:a]adelay=200|200,apad=whole_dur={target_dur}[a]",
                "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "18",
                "-c:a", "aac", "-b:a", "192k",
                "-t", str(target_dur),
                str(seg_mp4),
            ])
        else:
            raw_webm = await record_live_scene(sid, min_duration=target_dur)
            run_cmd([
                FFMPEG_EXE, "-y",
                "-i", str(raw_webm),
                "-loop", "1", "-t", str(target_dur), "-i", str(overlay_png),
                "-i", str(audio_mp3),
                "-filter_complex",
                f"[0:v]fps={FPS},scale={WIDTH}:{HEIGHT},format=rgba,tpad=stop_mode=clone:stop_duration=4[base];"
                f"[base][1:v]overlay=0:0:shortest=1:format=auto,format=yuv420p,fade=t=in:st=0:d=0.35,fade=t=out:st={max(0, target_dur-0.35):.2f}:d=0.35[v];"
                f"[2:a]adelay=200|200,apad=whole_dur={target_dur}[a]",
                "-map", "[v]", "-map", "[a]",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "18",
                "-c:a", "aac", "-b:a", "192k",
                "-t", str(target_dur),
                str(seg_mp4),
            ])

        segment_paths.append(seg_mp4)
        print(f"[SCENE DONE] {sid} -> {target_dur:.2f}s")

    # 3. Concatenate segments
    concat_txt = BUILD_DIR / "concat.txt"
    concat_txt.write_text(
        "\n".join(f"file '{p.as_posix()}'" for p in segment_paths),
        encoding="utf-8",
    )
    joined_mp4 = BUILD_DIR / "joined_no_bgm.mp4"
    run_cmd([
        FFMPEG_EXE, "-y",
        "-f", "concat", "-safe", "0", "-i", str(concat_txt),
        "-c", "copy",
        str(joined_mp4),
    ])

    # 4. Mix gentle ambient synth pad under voiceover
    bgm_wav = BUILD_DIR / "ambient_pad.wav"
    generate_ambient_pad(total_dur + 1.0, bgm_wav)
    run_cmd([
        FFMPEG_EXE, "-y",
        "-i", str(joined_mp4),
        "-i", str(bgm_wav),
        "-filter_complex",
        "[0:a]volume=1.35[vo];[1:a]volume=0.32[pad];[vo][pad]amix=inputs=2:duration=first:dropout_transition=2[aout]",
        "-map", "0:v", "-map", "[aout]",
        "-c:v", "copy",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        str(OUT_VIDEO),
    ])

    print(f"FINAL_VIDEO={OUT_VIDEO} TOTAL_EST_DURATION={total_dur:.2f}s")


if __name__ == "__main__":
    asyncio.run(main())

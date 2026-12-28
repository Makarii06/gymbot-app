import asyncio
import base64
import io
from typing import Any, List, Literal, Optional, Tuple

from fastapi import HTTPException

from app.config import settings


def _extract_media_b64(interaction: Any, expected_type: str) -> Optional[str]:
    helper = getattr(interaction, "output_image" if expected_type == "image" else "output_video", None)
    if helper is not None and getattr(helper, "data", None):
        return helper.data

    for step in getattr(interaction, "steps", None) or []:
        if getattr(step, "type", None) != "model_output":
            continue
        for item in getattr(step, "content", None) or []:
            if getattr(item, "type", None) == expected_type and getattr(item, "data", None):
                return item.data
    return None


def _slice_2x2_to_gif(image_bytes: bytes, *, frame_size: int = 480, duration_ms: int = 480) -> bytes:
    """Ріже 2×2 сітку на 4 кадри (з легким відступом від швів) і збирає ping-pong GIF."""
    from PIL import Image

    with Image.open(io.BytesIO(image_bytes)) as img:
        rgba = img.convert("RGB")
        w, h = rgba.size
        half_w = w // 2
        half_h = h // 2
        pad_x = max(1, int(half_w * 0.025))
        pad_y = max(1, int(half_h * 0.025))

        quadrants = [
            (pad_x, pad_y, half_w - pad_x, half_h - pad_y),
            (half_w + pad_x, pad_y, w - pad_x, half_h - pad_y),
            (pad_x, half_h + pad_y, half_w - pad_x, h - pad_y),
            (half_w + pad_x, half_h + pad_y, w - pad_x, h - pad_y),
        ]

        frames: List[Image.Image] = []
        for box in quadrants:
            crop = rgba.crop(box)
            resized = crop.resize((frame_size, frame_size), Image.Resampling.LANCZOS)
            paletted = resized.convert("P", palette=Image.Palette.ADAPTIVE, colors=128)
            frames.append(paletted)

    # Плавна петля 1 -> 2 -> 3 -> 4 -> 3 -> 2
    sequence = [frames[0], frames[1], frames[2], frames[3], frames[2], frames[1]]
    out = io.BytesIO()
    sequence[0].save(
        out,
        format="GIF",
        save_all=True,
        append_images=sequence[1:],
        duration=duration_ms,
        loop=0,
        optimize=True,
    )
    return out.getvalue()


def _build_image_prompt(
    name: str,
    description: Optional[str],
    details: Optional[str],
    primary_muscles: List[str],
) -> str:
    muscles_text = ", ".join(primary_muscles) if primary_muscles else "primary target muscles"
    extra = " ".join(p.strip() for p in [description or "", details or ""] if p and p.strip())
    extra_clause = f" Form notes: {extra[:350]}." if extra else ""
    return (
        f"Create a clean 2x2 grid (4 equal square panels, 2 rows x 2 columns) showing the exact "
        f"4 sequential phases of performing the gym exercise '{name}'. "
        "CRITICAL LAYOUT RULES: no borders, no grid lines, no gutters, no dividing frames, "
        "no text, no letters, no numbers, no arrows, no watermarks anywhere in the image. "
        "Top-left: starting position. Top-right: mid-movement / descent. "
        "Bottom-left: peak contraction / bottom position. Bottom-right: return / lock-out phase. "
        "Use the exact same minimalist athletic mannequin / 3D fitness figure, exact same outfit, "
        "exact same gym equipment, exact same fixed side-or-3/4 camera angle and framing in all 4 panels. "
        f"Solid dark slate studio background (#0f172a), soft dramatic rim lighting, subtly highlight "
        f"the active target muscles ({muscles_text}) in soft teal/emerald glow.{extra_clause}"
    )


def _build_video_prompt(
    name: str,
    description: Optional[str],
    details: Optional[str],
    primary_muscles: List[str],
) -> str:
    muscles_text = ", ".join(primary_muscles) if primary_muscles else "target muscles"
    extra = " ".join(p.strip() for p in [description or "", details or ""] if p and p.strip())
    extra_clause = f" Technique details: {extra[:350]}." if extra else ""
    return (
        f"A single unbroken static-camera instructional gym shot demonstrating proper form for "
        f"the exercise '{name}'. Show 1 to 2 smooth, controlled repetitions with clear full range of motion. "
        "One athletic person wearing minimalist dark fitness attire in a clean modern dark-slate gym studio "
        "(#0f172a background vibe), fixed side-3/4 camera angle, no camera cuts, no zoom transitions, "
        f"no on-screen text, no labels, no logos. Focus visual clarity on {muscles_text}.{extra_clause}"
    )


async def generate_exercise_media(
    name: str,
    *,
    description: Optional[str] = None,
    details: Optional[str] = None,
    primary_muscles: Optional[List[str]] = None,
    mode: Literal["gif_2x2", "video_omni"] = "gif_2x2",
    duration_sec: int = 4,
    client_override: Any = None,
) -> Tuple[bytes, str, str]:
    clean_name = (name or "").strip()
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="Спочатку вкажи назву вправи")

    muscles = [m.strip() for m in (primary_muscles or []) if m and m.strip()][:6]

    def _create_client(timeout_ms: int):
        if client_override is not None:
            return client_override
        if not settings.GEMINI_API_KEY:
            raise HTTPException(
                status_code=503,
                detail="GEMINI_API_KEY не налаштовано на сервері",
            )
        from google import genai

        return genai.Client(
            api_key=settings.GEMINI_API_KEY,
            http_options={"timeout": timeout_ms},
        )

    if mode == "gif_2x2":
        client = _create_client(120_000)
        prompt = _build_image_prompt(clean_name, description, details, muscles)

        def _call_img():
            return client.interactions.create(
                model=settings.GEMINI_IMAGE_MODEL,
                input=prompt,
                response_format={
                    "type": "image",
                    "aspect_ratio": "1:1",
                    "image_size": "1K",
                },
            )

        try:
            interaction = await asyncio.to_thread(_call_img)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Помилка генерації зображень: {exc}")

        img_b64 = _extract_media_b64(interaction, "image")
        if not img_b64:
            raise HTTPException(status_code=502, detail="Модель не повернула зображення. Спробуй ще раз.")

        raw_img = base64.b64decode(img_b64)
        try:
            gif_bytes = await asyncio.to_thread(_slice_2x2_to_gif, raw_img)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Помилка збирання GIF: {exc}")
        return gif_bytes, "image/gif", "exercise_demo.gif"

    # mode == "video_omni"
    safe_dur = max(3, min(8, int(duration_sec or 4)))
    client = _create_client(300_000)
    prompt = _build_video_prompt(clean_name, description, details, muscles)

    def _call_vid():
        return client.interactions.create(
            model=settings.GEMINI_VIDEO_MODEL,
            input=prompt,
            response_format={
                "type": "video",
                "aspect_ratio": "16:9",
                "resolution": "720p",
                "duration": f"{safe_dur}s",
            },
        )

    try:
        interaction = await asyncio.to_thread(_call_vid)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Помилка генерації відео: {exc}")

    vid_b64 = _extract_media_b64(interaction, "video")
    if not vid_b64:
        raise HTTPException(status_code=502, detail="Модель не повернула відео. Спробуй ще раз.")

    return base64.b64decode(vid_b64), "video/mp4", "exercise_demo.mp4"

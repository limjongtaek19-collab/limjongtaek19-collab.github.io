"""Serve the Shorts Studio and its authenticated rendering jobs."""
import hmac
import json
import mimetypes
import os
import re
import shutil
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit

from pipeline import produce

ROOT = Path(__file__).resolve().parents[1] / "shorts"
TOKEN = os.getenv("STUDIO_ACCESS_TOKEN", "")
ENABLED = bool(TOKEN and os.getenv("OPENAI_API_KEY") and shutil.which("ffmpeg") and shutil.which("ffprobe"))
JOBS = {}
LOCK = threading.Lock()
TTL = 24 * 60 * 60
JOB_PATH = re.compile(r"/shorts/api/jobs/([0-9a-f]{32})(/video)?")
MAX_RESULTS = 16


def expire_jobs():
    now = time.monotonic()
    for job_id, job in list(JOBS.items()):
        if "finished" in job and now - job["finished"] > TTL:
            shutil.rmtree(job["directory"], ignore_errors=True)
            del JOBS[job_id]


def generate(job, source, voice, music):
    def update(status, progress):
        with LOCK:
            job.update(status=status, progress=progress)

    try:
        title, scenes = produce(job["directory"], source, voice, music, update)
        with LOCK:
            job.update(title=title, scenes=scenes, status="영상 제작이 완료되었습니다.", progress=100)
    except Exception as error:
        print(f"Video job failed: {type(error).__name__}", flush=True)
        message = "영상을 만들지 못했습니다. 잠시 후 다시 시도해 주세요."
        if isinstance(error, ValueError) and str(error).endswith("주세요."):
            message = str(error)
        if isinstance(error, HTTPError) and error.code in (401, 403, 429):
            message = "AI 서비스 설정 또는 사용 한도를 확인해 주세요."
        with LOCK:
            job["error"] = message
    finally:
        for asset in job["directory"].iterdir():
            if asset.name != "short.mp4":
                asset.unlink(missing_ok=True)
        with LOCK:
            job["finished"] = time.monotonic()


class StudioHandler(BaseHTTPRequestHandler):
    def headers_for(self, status, content_type, size, private=False):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(size))
        self.send_header("X-Content-Type-Options", "nosniff")
        if private:
            self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.headers_for(status, "application/json; charset=utf-8", len(body), private=True)
        self.wfile.write(body)

    def error_json(self, status, message):
        self.send_json(status, {"error": message})

    def authorize(self):
        if not ENABLED:
            self.error_json(503, "제작 서버에 AI 설정이 필요합니다.")
            return False
        expected = ("Bearer " + TOKEN).encode()
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode(), expected):
            self.error_json(401, "스튜디오 접속 암호를 확인해 주세요.")
            return False
        return True

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/", "/shorts"):
            self.send_response(302)
            self.send_header("Location", "/shorts/")
            self.send_header("Content-Length", "0")
            self.end_headers()
        elif path == "/shorts/api/status":
            self.send_json(200, {"enabled": ENABLED})
        elif match := JOB_PATH.fullmatch(path):
            if not self.authorize():
                return
            movie = None
            with LOCK:
                expire_jobs()
                job = JOBS.get(match[1])
                if job and match[2] and job["progress"] == 100:
                    movie = (job["directory"] / "short.mp4").open("rb")
                if job:
                    view = {key: value for key, value in job.items() if key not in {"directory", "finished"}}
            if movie:
                with movie:
                    self.headers_for(200, "video/mp4", os.fstat(movie.fileno()).st_size, private=True)
                    shutil.copyfileobj(movie, self.wfile)
            elif job and not match[2]:
                self.send_json(200, view)
            else:
                self.error_json(404, "영상을 찾을 수 없습니다. 임시 저장된 영상은 24시간 뒤 삭제됩니다.")
        elif path in ("/shorts/", "/shorts/index.html", "/shorts/cover.jpg"):
            asset = ROOT / (path.rsplit("/", 1)[-1] or "index.html")
            body = asset.read_bytes()
            media = mimetypes.guess_type(asset.name)[0]
            self.headers_for(200, media + ("; charset=utf-8" if media == "text/html" else ""), len(body))
            self.wfile.write(body)
        else:
            self.error_json(404, "페이지를 찾을 수 없습니다.")

    def do_POST(self):
        if urlsplit(self.path).path != "/shorts/api/jobs":
            self.error_json(404, "요청을 찾을 수 없습니다.")
            return
        if not self.authorize():
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            source = body["source"].strip()
            voice = body["voice"]
            music = body["music"]
            if not 2 <= len(source) <= 1200 or voice not in ("male", "female") or not isinstance(music, bool):
                raise ValueError
        except (ValueError, KeyError, AttributeError, TypeError):
            self.error_json(400, "블로그 주소 또는 주제와 내레이션 옵션을 확인해 주세요.")
            return
        with LOCK:
            expire_jobs()
            busy = any("finished" not in job for job in JOBS.values())
            if not busy:
                if len(JOBS) >= MAX_RESULTS:
                    oldest = min(JOBS, key=lambda key: JOBS[key]["finished"])
                    shutil.rmtree(JOBS.pop(oldest)["directory"], ignore_errors=True)
                job_id = uuid.uuid4().hex
                job = {"directory": Path(tempfile.mkdtemp(prefix="jinggeomdari-")), "status": "제작을 시작합니다.", "progress": 0}
                JOBS[job_id] = job
        if busy:
            self.error_json(429, "다른 영상을 만들고 있습니다. 완료 후 다시 시도해 주세요.")
            return
        threading.Thread(target=generate, args=(job, source, voice, music), daemon=True).start()
        self.send_json(202, {"id": job_id})


if __name__ == "__main__":
    port = int(os.getenv("PORT", "3000"))
    print(f"Shorts Studio ready on port {port}. AI generation enabled: {ENABLED}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), StudioHandler).serve_forever()

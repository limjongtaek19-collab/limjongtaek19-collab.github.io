import json
import shutil
import tempfile
import unittest
from pathlib import Path

from pipeline import render, run


class VideoTests(unittest.TestCase):
    def test_korean_subtitles_audio_and_portrait_mp4(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            cover = Path(__file__).resolve().parents[1] / "shorts" / "cover.jpg"
            run("ffmpeg", "-v", "error", "-i", str(cover), "-frames:v", "1", "image0.png", cwd=folder)
            shutil.copyfile(folder / "image0.png", folder / "image1.png")
            for scene in range(2):
                for part in range(2):
                    run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=f=500:r=24000",
                        "-t", "11", f"voice{scene}-{part}.wav", cwd=folder)
            scenes = [{"captions": ["마음을 차분히 정리해 보세요.", "오늘의 작은 습관부터 시작하세요."]}] * 2
            render(folder, scenes, [(11, 11)] * 2, music=True)
            info = json.loads(run("ffprobe", "-v", "error", "-show_streams", "-show_format",
                                  "-of", "json", "short.mp4", cwd=folder))
            video, audio = info["streams"]
            self.assertEqual((video["codec_name"], video["width"], video["height"]), ("h264", 720, 1280))
            self.assertEqual(audio["codec_name"], "aac")
            self.assertTrue(40 <= float(info["format"]["duration"]) <= 60)
            self.assertIn("마음을 차분히", (folder / "captions.ass").read_text())

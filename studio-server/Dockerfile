FROM python:3.12-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 studio
WORKDIR /app
COPY shorts/ shorts/
COPY studio-server/server.py studio-server/pipeline.py studio-server/
USER studio
ENV PORT=3000 PYTHONDONTWRITEBYTECODE=1
EXPOSE 3000
CMD ["python", "studio-server/server.py"]

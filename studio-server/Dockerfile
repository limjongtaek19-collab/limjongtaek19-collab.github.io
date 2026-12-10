FROM python:3.12-slim AS studio
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 studio
WORKDIR /app
COPY --chown=studio:studio shorts/ shorts/
COPY --chown=studio:studio studio-server/server.py studio-server/pipeline.py studio-server/
USER studio
ENV PORT=3000 PYTHONDONTWRITEBYTECODE=1
EXPOSE 3000
CMD ["python", "studio-server/server.py"]

FROM studio AS test
COPY --chown=studio:studio studio-server/test_pipeline.py studio-server/

FROM studio AS production

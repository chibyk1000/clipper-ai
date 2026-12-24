from __future__ import annotations

import argparse
import time

from .config import load_config
from .db import claim_next_job, complete_job
from .pipeline.faceless import (
    process_ai_generation,
    process_campaign_draft,
    process_campaign_image,
    process_faceless_short,
)
from .pipeline.orchestrator import process_project, rerender_single_clip


def run_worker_loop(poll_interval_s: float = 1.5) -> None:
    config = load_config()
    print(f"[ai-worker] Listening for jobs (storage={config.storage_backend}, asr={config.asr_provider}, llm={config.llm_provider})...")
    while True:
        job = claim_next_job(config.database_url)
        if not job:
            time.sleep(poll_interval_s)
            continue

        job_id = str(job["id"])
        job_type = job["job_type"]
        payload = job.get("payload") or {}
        print(f"[ai-worker] Claimed job {job_id} ({job_type})")
        try:
            if job_type == "rerender_clip" and job.get("clip_id"):
                rerender_single_clip(str(job["clip_id"]), config)
            elif job_type == "ai_generation" and payload.get("generationId"):
                process_ai_generation(str(payload["generationId"]), config)
            elif job_type == "faceless_short" and payload.get("shortId"):
                process_faceless_short(str(payload["shortId"]), config)
            else:
                process_project(str(job["project_id"]), config)
            complete_job(config.database_url, job_id)
            print(f"[ai-worker] Completed job {job_id}")
        except Exception as exc:
            print(f"[ai-worker] Job {job_id} failed: {exc}")
            complete_job(config.database_url, job_id, error_message=str(exc)[:500])


def main() -> None:
    parser = argparse.ArgumentParser(description="Clipper AI Media & AI Worker")
    parser.add_argument("--project-id", help="Process a single project immediately and exit")
    parser.add_argument("--clip-id", help="Re-render a single clip immediately and exit")
    parser.add_argument("--generation-id", help="Run a single AI image/video generation and exit")
    parser.add_argument("--faceless-id", help="Render a single Faceless Short and exit")
    parser.add_argument("--campaign-id", help="Generate AI visual asset for a campaign and exit")
    parser.add_argument("--campaign-draft-id", help="Draft campaign with DeepSeek LLM and exit")
    args = parser.parse_args()

    config = load_config()
    if args.project_id:
        process_project(args.project_id, config)
    elif args.clip_id:
        rerender_single_clip(args.clip_id, config)
    elif args.generation_id:
        process_ai_generation(args.generation_id, config)
    elif args.faceless_id:
        process_faceless_short(args.faceless_id, config)
    elif args.campaign_id:
        process_campaign_image(args.campaign_id, config)
    elif args.campaign_draft_id:
        process_campaign_draft(args.campaign_draft_id, config)
    else:
        run_worker_loop()


if __name__ == "__main__":
    main()

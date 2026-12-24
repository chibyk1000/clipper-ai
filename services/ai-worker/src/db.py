from __future__ import annotations

import json
import uuid
from contextlib import contextmanager
from typing import TYPE_CHECKING, Any, Dict, Iterator, List, Optional
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import psycopg
from psycopg.rows import dict_row

if TYPE_CHECKING:
    from .models.meme_director import MemeAssetRecord


def _normalize_pg_url(database_url: str) -> str:
    """
    Ensure remote cloud Postgres (Supabase pooler, Neon, etc.) uses sslmode=require
    instead of verify-full/verify-ca (avoids Supabase intermediate CA verify errors).
    """
    try:
        parsed = urlparse(database_url)
        host = (parsed.hostname or "").lower()
        is_local = host in ("", "localhost", "127.0.0.1", "::1")
        if is_local:
            return database_url
        params = dict(parse_qsl(parsed.query, keep_blank_values=True))
        if params.get("sslmode") != "disable":
            params["sslmode"] = "require"
            # Prevent libpq from silently upgrading sslmode=require to verify-ca if ~/.postgresql/root.crt exists
            params.setdefault("sslrootcert", "/nonexistent")
        return urlunparse(parsed._replace(query=urlencode(params)))
    except Exception:
        return database_url


@contextmanager
def get_conn(database_url: str) -> Iterator[psycopg.Connection]:
    # prepare_threshold=None ensures compatibility with Supabase Transaction Pooler (port 6543)
    conn_str = _normalize_pg_url(database_url)
    with psycopg.connect(conn_str, row_factory=dict_row, prepare_threshold=None) as conn:
        yield conn


class JobCancelledError(RuntimeError):
    """Raised when a user or admin stops an in-flight job."""


def update_project_stage(
    database_url: str,
    project_id: str,
    status: str,
    progress: int,
    stage_message: str,
    error_message: Optional[str] = None,
    duration_seconds: Optional[int] = None,
    transcript_r2_key: Optional[str] = None,
) -> None:
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            if status != "FAILED":
                cur.execute(
                    "SELECT status, error_message FROM projects WHERE id = %s",
                    (project_id,),
                )
                row = cur.fetchone()
                if row and row["status"] == "FAILED" and "stopped by" in str(row.get("error_message") or "").lower():
                    raise JobCancelledError(f"Project {project_id} was stopped by user")

            cur.execute(
                """
                UPDATE projects
                SET status = %s,
                    progress = %s,
                    stage_message = %s,
                    error_message = COALESCE(%s, error_message),
                    duration_seconds = COALESCE(%s, duration_seconds),
                    transcript_r2_key = COALESCE(%s, transcript_r2_key),
                    updated_at = NOW()
                WHERE id = %s
                """,
                (
                    status,
                    progress,
                    stage_message,
                    error_message,
                    duration_seconds,
                    transcript_r2_key,
                    project_id,
                ),
            )
        conn.commit()


def fetch_project(database_url: str, project_id: str) -> Optional[Dict[str, Any]]:
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT p.*, w.plan_tier
                FROM projects p
                JOIN workspaces w ON w.id = p.workspace_id
                WHERE p.id = %s
                """,
                (project_id,),
            )
            return cur.fetchone()


def fetch_meme_assets(database_url: str, workspace_id: Optional[str]) -> List[MemeAssetRecord]:
    from .models.meme_director import MemeAssetRecord

    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, slug, title, category, insert_mode, chroma_key_hex,
                       duration_ms, video_r2_key, tags, intent_embedding
                FROM meme_assets
                WHERE workspace_id IS NULL OR workspace_id = %s
                ORDER BY created_at ASC
                """,
                (workspace_id,),
            )
            rows = cur.fetchall()
            return [
                MemeAssetRecord(
                    id=str(r["id"]),
                    slug=r["slug"],
                    title=r["title"],
                    category=r["category"],
                    insert_mode=r["insert_mode"],
                    chroma_key_hex=r["chroma_key_hex"],
                    duration_ms=int(r["duration_ms"]),
                    video_r2_key=r["video_r2_key"],
                    tags=list(r["tags"] or []),
                    intent_embedding=[float(x) for x in (r["intent_embedding"] or [])],
                )
                for r in rows
            ]


def record_hype_events(database_url: str, project_id: str, events: List[Dict[str, Any]]) -> None:
    if not events:
        return
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM hype_events WHERE project_id = %s", (project_id,))
            for ev in events:
                cur.execute(
                    """
                    INSERT INTO hype_events (
                      project_id, timestamp_ms, chat_zscore, audio_hype_score,
                      visual_action_score, trigger_reason, promoted_to_clip
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        project_id,
                        int(ev["timestamp_ms"]),
                        float(ev.get("chat_zscore", 0.0)),
                        float(ev.get("audio_hype_score", 0.0)),
                        float(ev.get("visual_action_score", 0.0)),
                        str(ev.get("trigger_reason", "High-catching spike")),
                        bool(ev.get("promoted_to_clip", False)),
                    ),
                )
        conn.commit()


def save_generated_clip(
    database_url: str,
    project_id: str,
    clip_data: Dict[str, Any],
    meme_inserts: List[Dict[str, Any]],
    render_status: str = "ready",
) -> str:
    clip_id = str(uuid.uuid4())
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO clips (
                  id, project_id, title, hook_summary, start_ms, end_ms, catch_score,
                  score_breakdown, layout_mode, facecam_box, crop_keyframes,
                  caption_style, edited_words, meme_intensity,
                  video_r2_key, thumbnail_r2_key, render_status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s, %s, %s, %s)
                """,
                (
                    clip_id,
                    project_id,
                    clip_data["title"],
                    clip_data["hook_summary"],
                    int(clip_data["start_ms"]),
                    int(clip_data["end_ms"]),
                    int(clip_data["catch_score"]),
                    json.dumps(clip_data["score_breakdown"]),
                    clip_data["layout_mode"],
                    json.dumps(clip_data["facecam_box"]) if clip_data.get("facecam_box") else None,
                    json.dumps(clip_data["crop_keyframes"]) if clip_data.get("crop_keyframes") else None,
                    json.dumps(clip_data["caption_style"]),
                    json.dumps(clip_data["edited_words"]),
                    clip_data["meme_intensity"],
                    clip_data.get("video_r2_key"),
                    clip_data.get("thumbnail_r2_key"),
                    render_status,
                ),
            )
            for ins in meme_inserts:
                cur.execute(
                    """
                    INSERT INTO clip_meme_inserts (
                      clip_id, meme_asset_id, trigger_ms, duration_ms, insert_mode,
                      audio_mix_mode, position_box, ai_rationale
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s)
                    """,
                    (
                        clip_id,
                        ins["meme_asset_id"],
                        int(ins["trigger_ms"]),
                        int(ins["duration_ms"]),
                        ins["insert_mode"],
                        ins["audio_mix_mode"],
                        json.dumps(ins["position_box"]) if ins.get("position_box") else None,
                        ins.get("ai_rationale"),
                    ),
                )
        conn.commit()
    return clip_id


def settle_or_refund_credits(
    database_url: str,
    workspace_id: str,
    project_id: str,
    actual_seconds: Optional[int],
    refund_all: bool = False,
) -> None:
    """Atomic idempotent credit settlement or full refund on pipeline failure."""
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT COALESCE(SUM(delta_seconds), 0) AS reserved_delta
                FROM credit_ledger
                WHERE project_id = %s AND type = 'reserve'
                """,
                (project_id,),
            )
            row = cur.fetchone()
            reserved_abs = abs(int(row["reserved_delta"])) if row else 0
            if reserved_abs <= 0:
                return

            if refund_all:
                delta = reserved_abs
                entry_type = "refund"
                idem = f"refund:{project_id}"
                note = "Automatic refund after pipeline failure"
            else:
                target_cost = max(30, int(actual_seconds or 30))
                delta = reserved_abs - target_cost  # positive => refund excess, negative => extra deduction
                entry_type = "settle"
                idem = f"settle:{project_id}"
                note = f"Settled actual duration ({target_cost}s vs {reserved_abs}s reserved)"

            if delta == 0:
                return

            cur.execute(
                """
                INSERT INTO credit_ledger (workspace_id, project_id, type, delta_seconds, note, idempotency_key)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (idempotency_key) DO NOTHING
                RETURNING id
                """,
                (workspace_id, project_id, entry_type, delta, note, idem),
            )
            inserted = cur.fetchone()
            if inserted:
                cur.execute(
                    """
                    UPDATE workspaces
                    SET credit_balance_seconds = GREATEST(0, credit_balance_seconds + %s)
                    WHERE id = %s
                    """,
                    (delta, workspace_id),
                )
        conn.commit()


def claim_next_job(database_url: str) -> Optional[Dict[str, Any]]:
    """Claim the next pending job using PostgreSQL FOR UPDATE SKIP LOCKED."""
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH next_job AS (
                  SELECT id FROM pipeline_jobs
                  WHERE status = 'pending'
                  ORDER BY created_at ASC
                  LIMIT 1
                  FOR UPDATE SKIP LOCKED
                )
                UPDATE pipeline_jobs pj
                SET status = 'running',
                    attempts = pj.attempts + 1,
                    locked_at = NOW(),
                    updated_at = NOW()
                FROM next_job
                WHERE pj.id = next_job.id
                RETURNING pj.*
                """
            )
            job = cur.fetchone()
        conn.commit()
        return job


def fetch_default_brand_kit(database_url: str, workspace_id: str) -> Optional[Dict[str, Any]]:
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT * FROM brand_kits
                WHERE workspace_id = %s AND is_default = TRUE
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (workspace_id,),
            )
            return cur.fetchone()


def fetch_workspace_feedback(database_url: str, workspace_id: str) -> List[Dict[str, Any]]:
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT f.score_delta, c.score_breakdown
                FROM clip_feedback_events f
                JOIN clips c ON c.id = f.clip_id
                WHERE f.workspace_id = %s
                ORDER BY f.created_at DESC
                LIMIT 100
                """,
                (workspace_id,),
            )
            return list(cur.fetchall())


def complete_job(database_url: str, job_id: str, error_message: Optional[str] = None) -> None:
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE pipeline_jobs
                SET status = %s,
                    error_message = %s,
                    updated_at = NOW()
                WHERE id = %s
                """,
                ("failed" if error_message else "completed", error_message, job_id),
            )
        conn.commit()

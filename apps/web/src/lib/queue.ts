import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { db, pipelineJobs } from "@clipper/db";

const WORKSPACE_ROOT = path.resolve(process.cwd(), "../..");

async function maybeDispatchModalGpu(jobType: string, targetId: string): Promise<boolean> {
  if (process.env.PREFER_LOCAL_WORKER === "true") return false;
  const webhookUrl = process.env.MODAL_WORKER_WEBHOOK_URL?.trim();
  if (!webhookUrl) return false;
  try {
    const resp = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobType,
        targetId,
        secret: process.env.MODAL_WEBHOOK_SECRET ?? "",
      }),
    });
    if (!resp.ok) {
      console.error("[queue] Modal dispatch rejected:", resp.status, await resp.text());
      return false;
    }
    const data = await resp.json().catch(() => null);
    return Boolean(data?.accepted);
  } catch (err) {
    console.error("[queue] Modal GPU dispatch failed:", err);
    return false;
  }
}

function maybeSpawnLocalWorker(
  flag:
    | "--project-id"
    | "--clip-id"
    | "--generation-id"
    | "--faceless-id"
    | "--campaign-id"
    | "--campaign-draft-id",
  id: string
): void {
  if (process.env.AUTO_SPAWN_WORKER === "false") return;
  const venvPython = path.join(WORKSPACE_ROOT, "services", "ai-worker", ".venv", "bin", "python");
  if (!fs.existsSync(venvPython)) return;

  const workerCwd = path.join(WORKSPACE_ROOT, "services", "ai-worker");
  const child = spawn(venvPython, ["-m", "src.worker", flag, id], {
    cwd: workerCwd,
    detached: true,
    stdio: "ignore",
    env: { ...process.env },
  });
  child.unref();
}

export async function enqueueProjectProcessing(projectId: string): Promise<string> {
  const [job] = await db
    .insert(pipelineJobs)
    .values({
      projectId,
      jobType: "process_project",
      status: "pending",
      payload: { projectId },
    })
    .returning();

  const dispatched = await maybeDispatchModalGpu("process_project", projectId);
  if (!dispatched) {
    maybeSpawnLocalWorker("--project-id", projectId);
  }
  return job.id;
}

export async function enqueueClipRerender(projectId: string, clipId: string): Promise<string> {
  const [job] = await db
    .insert(pipelineJobs)
    .values({
      projectId,
      clipId,
      jobType: "rerender_clip",
      status: "pending",
      payload: { projectId, clipId },
    })
    .returning();

  const dispatched = await maybeDispatchModalGpu("rerender_clip", clipId);
  if (!dispatched) {
    maybeSpawnLocalWorker("--clip-id", clipId);
  }
  return job.id;
}

export async function enqueueAiGeneration(generationId: string): Promise<void> {
  const dispatched = await maybeDispatchModalGpu("ai_generation", generationId);
  if (!dispatched) {
    maybeSpawnLocalWorker("--generation-id", generationId);
  }
}

export async function enqueueFacelessShort(shortId: string): Promise<void> {
  const dispatched = await maybeDispatchModalGpu("faceless_short", shortId);
  if (!dispatched) {
    maybeSpawnLocalWorker("--faceless-id", shortId);
  }
}

export async function enqueueCampaignImage(campaignId: string): Promise<void> {
  const dispatched = await maybeDispatchModalGpu("campaign_image", campaignId);
  if (!dispatched) {
    maybeSpawnLocalWorker("--campaign-id", campaignId);
  }
}

export async function enqueueCampaignDraft(
  campaignId: string,
  generateImage: boolean
): Promise<boolean> {
  const jobType = generateImage ? "draft_campaign_with_image" : "draft_campaign";
  const dispatched = await maybeDispatchModalGpu(jobType, campaignId);
  if (!dispatched) {
    maybeSpawnLocalWorker("--campaign-draft-id", campaignId);
  }
  return dispatched;
}

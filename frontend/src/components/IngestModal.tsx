import React, { useEffect, useState } from "react";
import { CheckCircle2, FileUp, Loader2, X, XCircle } from "lucide-react";
import { JobStatus } from "../types";

interface IngestModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl: string;
  token: string | null;
}

export const IngestModal: React.FC<IngestModalProps> = ({ isOpen, onClose, apiBaseUrl, token }) => {
  const [dragActive, setDragActive] = useState(false);
  const [jobs, setJobs] = useState<JobStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const activeJobs = jobs.filter((j) => j.status === "queued" || j.status === "processing");
    if (activeJobs.length === 0) return;

    const timer = setInterval(async () => {
      const updated = await Promise.all(
        jobs.map(async (job) => {
          if (job.status === "completed" || job.status === "failed") return job;
          try {
            const res = await fetch(`${apiBaseUrl}/api/jobs/${job.job_id}`);
            if (!res.ok) return job;
            return (await res.json()) as JobStatus;
          } catch {
            return job;
          }
        })
      );
      setJobs(updated);
    }, 1500);

    return () => clearInterval(timer);
  }, [isOpen, jobs, apiBaseUrl]);

  if (!isOpen) return null;

  const uploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setUploading(true);

    try {
      for (const file of Array.from(fileList)) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch(`${apiBaseUrl}/api/ingest`, {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          body: formData,
        });
        if (!res.ok) {
          const detail = await res.json().catch(() => ({ detail: "Upload failed" }));
          throw new Error(detail.detail || `Failed to upload ${file.name}`);
        }
        const data = await res.json();
        setJobs((prev) => [
          {
            job_id: data.job_id,
            filename: data.filename,
            status: data.status,
            chunks_total: 0,
            chunks_inserted: 0,
            chunks_skipped_dedup: 0,
          },
          ...prev,
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-neutral-950 border border-neutral-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">
            Ingest Private Knowledge &amp; Code
          </h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-900 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              uploadFiles(e.dataTransfer.files);
            }}
            className={`flex flex-col items-center justify-center border-2 border-dashed rounded-xl p-8 cursor-pointer transition ${
              dragActive
                ? "border-white bg-neutral-900"
                : "border-neutral-700 hover:border-neutral-500 bg-black"
            }`}
          >
            <FileUp className="w-8 h-8 text-white mb-2" />
            <p className="text-sm font-medium text-white">
              {uploading ? "Uploading..." : "Drop files here or click to browse"}
            </p>
            <p className="text-xs text-neutral-500 mt-1">
              Supports .md, .pdf, .txt, .py, .ts, .js (SHA-256 deduplicated)
            </p>
            <input
              type="file"
              multiple
              accept=".md,.markdown,.pdf,.txt,.py,.js,.jsx,.ts,.tsx"
              onChange={(e) => uploadFiles(e.target.files)}
              className="hidden"
            />
          </label>

          {error && (
            <div className="p-3 rounded-lg bg-neutral-900 border border-white/30 text-xs text-white">
              {error}
            </div>
          )}

          {jobs.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              <p className="text-xs font-medium text-neutral-400">Ingestion Jobs</p>
              {jobs.map((job) => (
                <div
                  key={job.job_id}
                  className="p-3 rounded-xl bg-black border border-neutral-800 flex items-center justify-between text-xs"
                >
                  <div className="min-w-0 pr-3">
                    <p className="font-medium text-white truncate">{job.filename}</p>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      {job.status === "completed"
                        ? `Total: ${job.chunks_total} | Inserted: ${job.chunks_inserted} | Dedup skipped: ${job.chunks_skipped_dedup}`
                        : job.error || `Status: ${job.status}`}
                    </p>
                  </div>
                  {job.status === "completed" ? (
                    <CheckCircle2 className="w-4 h-4 text-white shrink-0" />
                  ) : job.status === "failed" ? (
                    <XCircle className="w-4 h-4 text-neutral-400 shrink-0" />
                  ) : (
                    <Loader2 className="w-4 h-4 text-white animate-spin shrink-0" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

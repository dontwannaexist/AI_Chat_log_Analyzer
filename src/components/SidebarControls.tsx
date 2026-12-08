import React, { useRef, useState } from 'react';
import { Check, Copy, FileText, Trash2, Upload } from 'lucide-react';
import { BUILTIN_MODEL_PRICING } from '../analyzer/pricing.ts';
import type { BillingMode, InputFormat } from '../analyzer/types.ts';

export interface LoadedLogSource {
  fileName: string;
  content: string;
  byteSize: number;
  lineCount: number;
  isSample: boolean;
}

interface SidebarControlsProps {
  loadedSource: LoadedLogSource | null;
  detectedFormat?: InputFormat;
  gapMinutes: number;
  defaultModel: string;
  billingMode: BillingMode;
  uploadError: string | null;
  onFileLoaded: (source: LoadedLogSource) => void;
  onUploadError: (message: string | null) => void;
  onLoadSampleChatLog: () => void;
  onLoadSampleTranscript: () => void;
  onClearFile: () => void;
  onGapMinutesChange: (value: number) => void;
  onDefaultModelChange: (modelKey: string) => void;
  onBillingModeChange: (mode: BillingMode) => void;
}

const ACCEPTED_EXTENSIONS = ['.jsonl', '.ndjson', '.json', '.csv', '.tsv', '.txt', '.log'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function groupModelsByProvider() {
  const groups = new Map<string, typeof BUILTIN_MODEL_PRICING>();
  for (const model of BUILTIN_MODEL_PRICING) {
    const list = groups.get(model.provider) ?? [];
    list.push(model);
    groups.set(model.provider, list);
  }
  return [...groups.entries()];
}

const MODEL_GROUPS = groupModelsByProvider();

export function SidebarControls({
  loadedSource,
  detectedFormat,
  gapMinutes,
  defaultModel,
  billingMode,
  uploadError,
  onFileLoaded,
  onUploadError,
  onLoadSampleChatLog,
  onLoadSampleTranscript,
  onClearFile,
  onGapMinutesChange,
  onDefaultModelChange,
  onBillingModeChange,
}: SidebarControlsProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  const readFile = (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.parquet')) {
      onUploadError(
        `"${file.name}" is a binary Parquet file. Export or convert it to .jsonl, .json, or .csv first.`,
      );
      return;
    }
    if (/\.(gz|zip|tar|bz2|xz|zst)$/.test(lowerName)) {
      onUploadError(
        `"${file.name}" is a compressed archive. Decompress it to .jsonl, .json, .csv, or .txt before uploading.`,
      );
      return;
    }
    const hasAcceptedExt = ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!hasAcceptedExt) {
      onUploadError(
        `Unsupported file type "${file.name}". Please upload .jsonl, .ndjson, .json, .csv, .tsv, .txt, or .log.`,
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (!content.trim()) {
        onUploadError(`"${file.name}" is empty. Upload a file containing chat exchanges.`);
        return;
      }
      onUploadError(null);
      onFileLoaded({
        fileName: file.name,
        content,
        byteSize: file.size,
        lineCount: content.split(/\r?\n/).length,
        isSample: false,
      });
    };
    reader.onerror = () => {
      onUploadError(`Could not read "${file.name}". Check file permissions and try again.`);
    };
    reader.readAsText(file);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      readFile(file);
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      readFile(file);
    }
    event.target.value = '';
  };

  const inputArg = loadedSource?.fileName ?? 'samples/chat-log.jsonl';
  const cliCommand = `npm run analyze -- ${inputArg} report.md --gap-minutes ${gapMinutes} --default-model ${defaultModel} --billing-mode ${billingMode}`;

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 1800);
    } catch {
      setCopiedCli(false);
    }
  };

  return (
    <aside className="w-full lg:w-[300px] xl:w-[320px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
      {/* Input Source Section */}
      <div className="p-5 border-b border-slate-200">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900">Input Log</h2>
          {loadedSource && (
            <button
              type="button"
              onClick={onClearFile}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS.join(',')}
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Upload chat log file"
        />

        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-4 text-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
            isDragging
              ? 'border-blue-600 bg-blue-50/70'
              : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50'
          }`}
        >
          <Upload className="w-5 h-5 mx-auto text-slate-500 mb-2" />
          <p className="text-sm font-medium text-slate-800">
            Drop chat log or browse
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono">
            .jsonl · .json · .csv · .tsv · .txt
          </p>
        </div>

        {uploadError && (
          <p className="mt-2.5 text-xs text-red-700 leading-relaxed" role="alert">
            {uploadError}
          </p>
        )}

        <div className="mt-3 space-y-2">
          <button
            type="button"
            onClick={onLoadSampleChatLog}
            className="w-full py-2 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            Load samples/chat-log.jsonl
          </button>

          <button
            type="button"
            onClick={onLoadSampleTranscript}
            className="w-full py-1.5 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors text-center whitespace-nowrap cursor-pointer"
          >
            Or try plain-text transcript.log
          </button>
        </div>

        {loadedSource && (
          <div className="mt-4 pt-3.5 border-t border-slate-100">
            <p className="text-xs font-medium text-slate-500">Active file</p>
            <p
              className="mt-0.5 text-xs font-mono font-medium text-slate-900 truncate"
              title={loadedSource.fileName}
            >
              {loadedSource.fileName}
            </p>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 font-mono tabular-nums">
              <span>{detectedFormat ? detectedFormat.toUpperCase() : 'AUTO'}</span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(loadedSource.byteSize)}</span>
              <span aria-hidden="true">·</span>
              <span>{loadedSource.lineCount.toLocaleString()} lines</span>
            </div>
          </div>
        )}
      </div>

      {/* Analyzer Configuration Section */}
      <div className="p-5 border-b border-slate-200 space-y-5">
        <h2 className="text-sm font-semibold text-slate-900">Configuration</h2>

        {/* Gap Minutes */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="gap-minutes-input"
              className="text-xs font-medium text-slate-700"
            >
              Conversation Split Gap
            </label>
            <span className="text-xs font-mono text-slate-400">--gap-minutes</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                id="gap-minutes-input"
                type="number"
                min={1}
                max={1440}
                step={1}
                value={gapMinutes}
                onChange={(e) => {
                  const parsed = Number(e.target.value);
                  if (Number.isFinite(parsed) && parsed >= 1) {
                    onGapMinutesChange(Math.min(1440, Math.round(parsed)));
                  }
                }}
                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 pr-12 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                min
              </span>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {[15, 30, 60].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onGapMinutesChange(preset)}
                  className={`px-2 py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    gapMinutes === preset
                      ? 'bg-white text-slate-900 font-medium shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {preset}m
                </button>
              ))}
            </div>
          </div>

          <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
            Inactivity threshold used to split ungrouped messages into new conversations.
          </p>
        </div>

        {/* Default Model */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="default-model-select"
              className="text-xs font-medium text-slate-700"
            >
              Default Model
            </label>
            <span className="text-xs font-mono text-slate-400">--default-model</span>
          </div>

          <select
            id="default-model-select"
            value={defaultModel}
            onChange={(e) => onDefaultModelChange(e.target.value)}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none cursor-pointer"
          >
            {MODEL_GROUPS.map(([provider, models]) => (
              <optgroup key={provider} label={provider}>
                {models.map((m) => (
                  <option key={m.modelKey} value={m.modelKey}>
                    {m.displayName} (${m.inputPerMillionUsd} / ${m.outputPerMillionUsd})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
            Applied when log entries omit a model field. Rates shown per 1M in/out tokens.
          </p>
        </div>

        {/* Billing Mode */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-slate-700">Billing Mode</span>
            <span className="text-xs font-mono text-slate-400">--billing-mode</span>
          </div>

          <div
            role="group"
            aria-label="Billing mode"
            className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
          >
            <button
              type="button"
              onClick={() => onBillingModeChange('direct')}
              className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                billingMode === 'direct'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Direct
            </button>
            <button
              type="button"
              onClick={() => onBillingModeChange('cumulative')}
              className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                billingMode === 'cumulative'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cumulative
            </button>
          </div>

          <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
            {billingMode === 'direct'
              ? 'Prices each message independently as input or output tokens.'
              : 'Re-counts prior conversation history as input tokens on every assistant turn.'}
          </p>
        </div>
      </div>

      {/* Equivalent Batch CLI Command */}
      <div className="p-5 mt-auto">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-slate-700">Equivalent CLI Command</span>
          <button
            type="button"
            onClick={handleCopyCli}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedCli ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy
              </>
            )}
          </button>
        </div>
        <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] leading-relaxed font-mono text-slate-700 overflow-x-auto whitespace-pre-wrap break-all">
          {cliCommand}
        </pre>
      </div>
    </aside>
  );
}

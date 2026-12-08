/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileText } from 'lucide-react';
import sampleChatLogRaw from '../samples/chat-log.jsonl?raw';
import sampleTranscriptRaw from '../samples/transcript.log?raw';
import { analyzeChatLog } from './analyzer/pipeline.ts';
import { renderReport } from './analyzer/reporter.ts';
import type { BillingMode, PromptCategory, ReportFormat } from './analyzer/types.ts';
import { ConversationExplorer } from './components/ConversationExplorer.tsx';
import { ReportPreviewPanel } from './components/ReportPreviewPanel.tsx';
import { SidebarControls, type LoadedLogSource } from './components/SidebarControls.tsx';
import { SummaryMetrics } from './components/SummaryMetrics.tsx';

function createSampleSource(fileName: string, content: string): LoadedLogSource {
  return {
    fileName,
    content,
    byteSize: new TextEncoder().encode(content).length,
    lineCount: content.split(/\r?\n/).length,
    isSample: true,
  };
}

const DEFAULT_SAMPLE_SOURCE = createSampleSource(
  'samples/chat-log.jsonl',
  sampleChatLogRaw,
);

function getDownloadBaseName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? 'chat-log';
  const dotIdx = base.lastIndexOf('.');
  return dotIdx > 0 ? base.slice(0, dotIdx) : base;
}

function triggerFileDownload(content: string, fileName: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [loadedSource, setLoadedSource] = useState<LoadedLogSource | null>(
    DEFAULT_SAMPLE_SOURCE,
  );
  const [gapMinutes, setGapMinutes] = useState<number>(30);
  const [defaultModel, setDefaultModel] = useState<string>('gpt-4o');
  const [billingMode, setBillingMode] = useState<BillingMode>('direct');
  const [selectedCategory, setSelectedCategory] = useState<PromptCategory | 'all'>('all');
  const [uploadError, setUploadError] = useState<string | null>(null);

  const analysisResult = useMemo(() => {
    if (!loadedSource) return { report: null, error: null as string | null };
    try {
      const report = analyzeChatLog(loadedSource.content, {
        inputFile: loadedSource.fileName,
        gapMinutes,
        defaultModel,
        billingMode,
      });
      return { report, error: null as string | null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { report: null, error: message };
    }
  }, [loadedSource, gapMinutes, defaultModel, billingMode]);

  const { report, error: analysisError } = analysisResult;

  const handleLoadSampleChatLog = () => {
    setUploadError(null);
    setSelectedCategory('all');
    setLoadedSource(DEFAULT_SAMPLE_SOURCE);
  };

  const handleLoadSampleTranscript = () => {
    setUploadError(null);
    setSelectedCategory('all');
    setLoadedSource(createSampleSource('samples/transcript.log', sampleTranscriptRaw));
  };

  const handleFileLoaded = (source: LoadedLogSource) => {
    setSelectedCategory('all');
    setLoadedSource(source);
  };

  const handleClearFile = () => {
    setUploadError(null);
    setSelectedCategory('all');
    setLoadedSource(null);
  };

  const handleDownloadReport = (format: ReportFormat, compact = false) => {
    if (!report) return;
    const output = renderReport(report, { format, compact });
    const baseName = getDownloadBaseName(report.inputFile);
    const mimeByFormat: Record<ReportFormat, string> = {
      md: 'text/markdown;charset=utf-8',
      json: 'application/json;charset=utf-8',
      csv: 'text/csv;charset=utf-8',
      txt: 'text/plain;charset=utf-8',
    };
    triggerFileDownload(output, `${baseName}.report.${format}`, mimeByFormat[format]);
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-20 h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
        <a
          href="#summary"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('summary');
          }}
          className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          AI Chat Log Analyzer
        </a>

        <nav
          aria-label="Report sections"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => scrollToSection('summary')}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Summary
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('conversations')}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Conversations
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('report-preview')}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Report Preview
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={!report}
            onClick={() => handleDownloadReport('md', false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            Download Report
          </button>
        </div>
      </header>

      {/* Main Workspace: Sidebar + Results Dashboard */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <SidebarControls
          loadedSource={loadedSource}
          detectedFormat={report?.detectedFormat}
          gapMinutes={gapMinutes}
          defaultModel={defaultModel}
          billingMode={billingMode}
          uploadError={uploadError}
          onFileLoaded={handleFileLoaded}
          onUploadError={setUploadError}
          onLoadSampleChatLog={handleLoadSampleChatLog}
          onLoadSampleTranscript={handleLoadSampleTranscript}
          onClearFile={handleClearFile}
          onGapMinutesChange={setGapMinutes}
          onDefaultModelChange={setDefaultModel}
          onBillingModeChange={setBillingMode}
        />

        <main className="flex-1 min-w-0 p-6 lg:p-8">
          <div className="max-w-[1160px] mx-auto space-y-8">
            {!loadedSource ? (
              /* Empty State */
              <section className="bg-white border border-slate-200 rounded-lg p-10 text-center max-w-xl mx-auto my-12">
                <FileText className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                <h1 className="text-lg font-semibold text-slate-900">
                  No chat log loaded
                </h1>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Drop a <span className="font-mono">.jsonl</span>,{' '}
                  <span className="font-mono">.json</span>,{' '}
                  <span className="font-mono">.csv</span>,{' '}
                  <span className="font-mono">.tsv</span>, or{' '}
                  <span className="font-mono">.txt</span> chat log in the sidebar to
                  segment conversations, estimate tokens and cost, and classify prompt
                  purposes.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleLoadSampleChatLog}
                    className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Load samples/chat-log.jsonl
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSampleTranscript}
                    className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Load samples/transcript.log
                  </button>
                </div>
              </section>
            ) : analysisError ? (
              /* Parse Error State */
              <section
                role="alert"
                className="bg-white border border-red-200 rounded-lg p-6 max-w-2xl"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <h1 className="text-sm font-semibold text-slate-900">
                      Could not analyze {loadedSource.fileName}
                    </h1>
                    <p className="mt-1 text-sm text-red-700 leading-relaxed">
                      {analysisError}
                    </p>
                    <button
                      type="button"
                      onClick={handleLoadSampleChatLog}
                      className="mt-4 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                    >
                      Load samples/chat-log.jsonl instead
                    </button>
                  </div>
                </div>
              </section>
            ) : report ? (
              <>
                {/* Dashboard Heading & Metadata Line */}
                <div id="summary" className="scroll-mt-20">
                  <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                    Analysis Results
                  </h1>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="font-mono text-slate-700">{report.inputFile}</span>
                    <span aria-hidden="true">·</span>
                    <span>{report.detectedFormat.toUpperCase()}</span>
                    {report.summary.dateRange && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {report.summary.dateRange.earliest.slice(0, 16).replace('T', ' ')}{' '}
                          to{' '}
                          {report.summary.dateRange.latest.slice(0, 16).replace('T', ' ')} UTC
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Zero-Messages Diagnostic Notice */}
                {report.summary.totalMessages === 0 && (
                  <div
                    role="alert"
                    className="bg-white border border-amber-300 rounded-lg p-5 space-y-2.5 text-xs text-slate-700"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <p className="font-semibold text-slate-900">
                          No chat messages could be extracted from {report.inputFile}
                        </p>
                        <p className="leading-relaxed text-slate-600">
                          Detected format:{' '}
                          <span className="font-mono text-slate-800">
                            {report.detectedFormat}
                          </span>
                          . Supported structures include ShareGPT (
                          <span className="font-mono">conversations</span> with{' '}
                          <span className="font-mono">from/value</span>), LMSYS/WildChat (
                          <span className="font-mono">conversation</span>), OpenAI/HF (
                          <span className="font-mono">messages</span>,{' '}
                          <span className="font-mono">dialog</span>,{' '}
                          <span className="font-mono">utterances</span>,{' '}
                          <span className="font-mono">turns</span>,{' '}
                          <span className="font-mono">chat_messages</span>,{' '}
                          <span className="font-mono">mapping</span>), and prompt/response
                          or instruction/output pairs.
                        </p>
                        <pre className="p-2.5 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-600 overflow-x-auto whitespace-pre-wrap break-all">
                          {loadedSource.content.slice(0, 320).trim()}
                          {loadedSource.content.length > 320 ? '…' : ''}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}

                {/* Parse / Fallback Pricing Warnings */}
                {report.warnings.length > 0 && (
                  <div
                    role="status"
                    className="bg-amber-50/80 border border-amber-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        {report.warnings.length} analyzer{' '}
                        {report.warnings.length === 1 ? 'note' : 'notes'}
                      </p>
                      {report.warnings.map((warning, idx) => (
                        <p key={idx} className="text-amber-900 leading-relaxed">
                          {warning}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                {/* Summary KPIs, Prompt Purpose Breakdown & Model Cost Table */}
                <SummaryMetrics
                  report={report}
                  selectedCategory={selectedCategory}
                  onSelectCategory={setSelectedCategory}
                />

                {/* Segmented Conversations & Per-Message Inspector */}
                <div id="conversations" className="scroll-mt-20">
                  <ConversationExplorer
                    key={loadedSource.fileName}
                    conversations={report.conversations}
                    billingMode={billingMode}
                    selectedCategory={selectedCategory}
                    onSelectCategory={setSelectedCategory}
                  />
                </div>

                {/* Formatted Report Preview & Multi-Format Export */}
                <div className="scroll-mt-20">
                  <ReportPreviewPanel
                    report={report}
                    onDownload={handleDownloadReport}
                  />
                </div>
              </>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}

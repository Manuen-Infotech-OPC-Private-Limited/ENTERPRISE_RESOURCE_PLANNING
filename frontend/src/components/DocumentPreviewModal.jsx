import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, X } from 'lucide-react';
import API from '../services/api';
import { showAlert } from './ModalDialog';

/**
 * Single-source-of-truth Document Preview Modal.
 * Renders the exact HTML produced by the backend template engine and downloads
 * the Puppeteer-rendered PDF from that identical template.
 */
const DocumentPreviewModal = ({
  isOpen,
  onClose,
  title = 'Document Preview',
  icon = null,
  previewEndpoint,
  downloadEndpoint,
  downloadFilename = 'document.pdf',
  docxEndpoint = null,
  docxFilename = 'document.docx',
  closeLabel = 'Close',
  children = null,
}) => {
  const [html, setHtml] = useState('');
  const [resolvedFilename, setResolvedFilename] = useState(downloadFilename);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloadingType, setDownloadingType] = useState(null);
  const [frameHeight, setFrameHeight] = useState(760);
  const iframeRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !previewEndpoint) {
      setHtml('');
      setError('');
      return;
    }

    let cancelled = false;
    const loadPreview = async () => {
      try {
        setLoading(true);
        setError('');
        setResolvedFilename(downloadFilename);
        const res = await API.get(previewEndpoint);
        if (cancelled) return;
        setHtml(res.data?.html || '');
        if (res.data?.filename) {
          setResolvedFilename(res.data.filename);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load document preview:', err);
          setError(err.response?.data?.message || 'Failed to load document preview.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadPreview();
    return () => {
      cancelled = true;
    };
  }, [isOpen, previewEndpoint, downloadFilename]);

  const handleIframeLoad = () => {
    try {
      const doc = iframeRef.current?.contentDocument || iframeRef.current?.contentWindow?.document;
      const bodyHeight = doc?.body?.scrollHeight;
      if (bodyHeight && bodyHeight > 200) {
        setFrameHeight(Math.max(bodyHeight + 24, 520));
      }
    } catch {
      // Fallback height already applies
    }
  };

  const triggerDownload = async (endpoint, filename, mimeType, typeKey) => {
    if (!endpoint) return;
    try {
      setDownloadingType(typeKey);
      const res = await API.get(endpoint, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: mimeType }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error(`Failed to download ${typeKey}:`, err);
      await showAlert(`Failed to download ${typeKey.toUpperCase()}.`);
    } finally {
      setDownloadingType(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm z-50 flex items-start justify-center p-4 sm:p-6 overflow-y-auto animate-fade-in text-slate-800">
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-2xl relative my-8 text-slate-800 text-left">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-6 right-6 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer p-1.5 hover:bg-slate-100 rounded-lg"
          aria-label="Close preview"
        >
          <X size={20} />
        </button>

        <div className="pb-2 mb-5">
          <h3 className="text-xl font-black text-slate-800 flex items-center gap-2 pr-10">
            {icon || <FileText size={20} className="text-blue-500" />}
            {title}
          </h3>
        </div>

        <div className="max-w-[820px] mx-auto">
          {loading ? (
            <div className="h-[460px] flex flex-col items-center justify-center bg-slate-50 border border-slate-200 rounded-xl text-slate-500 gap-3">
              <Loader2 size={28} className="animate-spin text-blue-600" />
              <p className="text-xs font-semibold">Rendering document preview...</p>
            </div>
          ) : error ? (
            <div className="p-8 bg-red-50 border border-red-200 rounded-xl text-center text-xs text-red-700 font-semibold">
              {error}
            </div>
          ) : (
            <iframe
              ref={iframeRef}
              title={title}
              srcDoc={html}
              onLoad={handleIframeLoad}
              style={{ height: `${frameHeight}px` }}
              className="w-full border-0 rounded-sm shadow-2xl bg-white block"
              sandbox="allow-same-origin"
            />
          )}
        </div>

        {children}

        <div className="flex justify-end gap-3 mt-6 pt-4">
          {downloadEndpoint && (
            <button
              type="button"
              disabled={downloadingType !== null || loading}
              onClick={() =>
                triggerDownload(
                  downloadEndpoint,
                  resolvedFilename || downloadFilename,
                  'application/pdf',
                  'pdf'
                )
              }
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow-sm"
            >
              {downloadingType === 'pdf' ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Download size={14} />
              )}
              {downloadingType === 'pdf' ? 'Generating PDF...' : 'Download PDF'}
            </button>
          )}

          {docxEndpoint && (
            <button
              type="button"
              disabled={downloadingType !== null || loading}
              onClick={() =>
                triggerDownload(
                  docxEndpoint,
                  docxFilename,
                  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                  'docx'
                )
              }
              className="px-5 py-2.5 rounded-xl bg-[#4f46e5] hover:bg-[#4338ca] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow-sm"
            >
              {downloadingType === 'docx' ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Download size={14} />
              )}
              {downloadingType === 'docx' ? 'Downloading...' : 'Download Word'}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-800 text-xs font-semibold cursor-pointer transition-colors bg-white"
          >
            {closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DocumentPreviewModal;

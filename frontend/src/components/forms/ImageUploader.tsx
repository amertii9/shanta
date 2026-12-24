import React, { useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { apiRequest, resolveAssetUrl } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';

interface ImageUploaderProps {
  category: string;
  multiple?: boolean;
  urls: string[];
  onChange: (urls: string[]) => void;
  label?: string;
}

export const ImageUploader: React.FC<ImageUploaderProps> = ({
  category,
  multiple = false,
  urls,
  onChange,
  label,
}) => {
  const { t } = useLanguage();
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setErr('');
    try {
      const formData = new FormData();
      formData.append('category', category);
      Array.from(fileList).forEach((f) => formData.append('files', f));
      const res = await apiRequest<{ urls: string[] }>('/uploads', {
        method: 'POST',
        body: formData,
      });
      onChange(multiple ? [...urls, ...res.urls] : res.urls.slice(0, 1));
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-dash-muted">
        {label || t('Upload Photo / Receipt')}
      </label>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-dash-border bg-dash-input px-4 py-3 text-xs font-medium text-dash-muted transition hover:border-[#6C72FF] hover:bg-dash-surfaceAlt hover:text-dash-text">
        {uploading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-dash-primaryText" />
            <span>{t('Uploading...')}</span>
          </>
        ) : (
          <>
            <ImagePlus className="h-4 w-4 text-dash-primaryText" />
            <span>
              {multiple ? t('Select one or more photos') : t('Select image or PDF receipt')}
            </span>
          </>
        )}
        <input
          type="file"
          accept="image/*,.pdf"
          multiple={multiple}
          onChange={handleFiles}
          className="hidden"
        />
      </label>
      {err && <p className="text-xs text-dash-danger">{err}</p>}
      {urls.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {urls.map((u, idx) => (
            <div
              key={u + idx}
              className="relative h-16 w-16 overflow-hidden rounded-xl border border-dash-border bg-dash-input"
            >
              {u.endsWith('.pdf') ? (
                <a
                  href={resolveAssetUrl(u)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-full items-center justify-center text-[10px] font-semibold text-dash-primaryText"
                >
                  PDF
                </a>
              ) : (
                <img src={resolveAssetUrl(u)} alt="Uploaded" className="h-full w-full object-cover" />
              )}
              <button
                type="button"
                onClick={() => onChange(urls.filter((_, i) => i !== idx))}
                className="absolute right-0.5 top-0.5 rounded-full bg-[#081028]/80 p-0.5 text-white hover:bg-[#FF5A65]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

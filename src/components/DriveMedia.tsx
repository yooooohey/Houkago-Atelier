import React, {useEffect, useRef, useState} from 'react';
import {Film, Image as ImageIcon, User} from 'lucide-react';
import {
  fetchDriveFileObjectUrl,
  getCachedDriveFileMimeType,
  getCachedDriveFileObjectUrl,
} from '../services/apiClient';

interface DriveMediaProps {
  fileId?: string;
  alt: string;
  isVideo?: boolean;
  size?: 'thumb' | 'full';
  eager?: boolean;
  className?: string;
  fallbackKind?: 'avatar' | 'photo' | 'video';
}

export const DriveMedia: React.FC<DriveMediaProps> = ({
  fileId,
  alt,
  isVideo = false,
  size = 'thumb',
  eager = false,
  className = '',
  fallbackKind = 'photo',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const initialCached = fileId
    ? getCachedDriveFileObjectUrl(fileId, size) ||
      (size === 'full' ? getCachedDriveFileObjectUrl(fileId, 'thumb') : null)
    : null;

  const [inView, setInView] = useState(eager || size === 'full' || Boolean(initialCached));
  const [src, setSrc] = useState<string | null>(initialCached);
  const [detectedVideo, setDetectedVideo] = useState<boolean>(() =>
    Boolean(fileId && getCachedDriveFileMimeType(fileId)?.startsWith('video/')),
  );
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const effectiveIsVideo = isVideo || detectedVideo;

  // Lazy load offscreen thumbnails via IntersectionObserver
  useEffect(() => {
    if (inView || !fileId) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      {rootMargin: '260px'},
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [inView, fileId]);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!fileId) {
      setSrc(null);
      setDetectedVideo(false);
      setLoading(false);
      return;
    }

    const cachedMime = getCachedDriveFileMimeType(fileId);
    setDetectedVideo(Boolean(cachedMime?.startsWith('video/')));

    // Immediate memory hit (or thumb preview while full-size loads)
    const exactHit = getCachedDriveFileObjectUrl(fileId, size);
    if (exactHit) {
      setSrc(exactHit);
      setLoading(false);
      return;
    }

    if (size === 'full') {
      const thumbPreview = getCachedDriveFileObjectUrl(fileId, 'thumb');
      if (thumbPreview) setSrc(thumbPreview);
    }

    if (!inView) return;

    // Videos in grid thumbnails: fetch thumb image (lightweight JPEG) instead of downloading entire video!
    const requestSize: 'thumb' | 'full' = isVideo && size === 'full' ? 'full' : size;
    setLoading(true);
    fetchDriveFileObjectUrl(fileId, requestSize).then((url) => {
      if (!active) return;
      setLoading(false);
      const mime = getCachedDriveFileMimeType(fileId);
      if (mime?.startsWith('video/')) {
        setDetectedVideo(true);
      }
      if (url) {
        setSrc(url);
      } else {
        setFailed(true);
      }
    });

    return () => {
      active = false;
    };
  }, [fileId, size, isVideo, inView]);

  if (!src || failed) {
    return (
      <div
        ref={containerRef}
        className={`flex items-center justify-center bg-[#FCEEF2] dark:bg-[#32262C] text-[#A27B89] dark:text-[#CBB6BE] ${
          loading ? 'animate-pulse' : ''
        } ${className}`}
        aria-label={alt}
      >
        {fallbackKind === 'avatar' ? (
          <User className="w-[60%] h-[60%] max-w-5 max-h-5" />
        ) : fallbackKind === 'video' || effectiveIsVideo ? (
          <Film className="w-6 h-6" />
        ) : (
          <ImageIcon className="w-6 h-6" />
        )}
      </div>
    );
  }

  // Render <video> player only in full mode; grid thumbnails show crisp lightweight image preview
  if (effectiveIsVideo && size === 'full') {
    return (
      <video
        src={src}
        controls
        playsInline
        preload="metadata"
        className={`bg-[#1C1518] object-contain ${className}`}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${size === 'full' ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
};

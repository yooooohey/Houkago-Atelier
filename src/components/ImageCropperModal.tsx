import React, {useEffect, useRef, useState} from 'react';
import {Upload, X, ZoomIn, ZoomOut} from 'lucide-react';

interface ImageCropperModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  onCropped: (result: {
    base64Data: string;
    mimeType: string;
    fileName: string;
    previewDataUrl: string;
  }) => void;
}

export const ImageCropperModal: React.FC<ImageCropperModalProps> = ({
  open,
  title,
  onClose,
  onCropped,
}) => {
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState('photo.jpg');
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({x: 0, y: 0});
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({x: 0, y: 0, ox: 0, oy: 0});
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setImageEl(null);
      setZoom(1);
      setOffset({x: 0, y: 0});
    }
  }, [open]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !imageEl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = 280;
    canvas.width = size;
    canvas.height = size;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#FCEEF2';
    ctx.fillRect(0, 0, size, size);

    const baseScale = Math.max(size / imageEl.naturalWidth, size / imageEl.naturalHeight);
    const scale = baseScale * zoom;
    const drawW = imageEl.naturalWidth * scale;
    const drawH = imageEl.naturalHeight * scale;
    const dx = (size - drawW) / 2 + offset.x;
    const dy = (size - drawH) / 2 + offset.y;

    ctx.drawImage(imageEl, dx, dy, drawW, drawH);

    // Draw subtle matte circular crop guide overlay
    ctx.save();
    ctx.fillStyle = 'rgba(22, 24, 23, 0.42)';
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [imageEl, zoom, offset]);

  if (!open) return null;

  const loadFile = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    setFileName(file.name.replace(/\.[^.]+$/, '') + '_cropped.jpg');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setImageEl(img);
        setZoom(1);
        setOffset({x: 0, y: 0});
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    loadFile(file);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageEl) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y};
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => setDragging(false);

  const handleExport = () => {
    if (!imageEl) return;
    const outSize = 512;
    const previewSize = 280;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outSize;
    outCanvas.height = outSize;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outSize, outSize);

    const ratio = outSize / previewSize;
    const baseScale = Math.max(previewSize / imageEl.naturalWidth, previewSize / imageEl.naturalHeight);
    const scale = baseScale * zoom * ratio;
    const drawW = imageEl.naturalWidth * scale;
    const drawH = imageEl.naturalHeight * scale;
    const dx = (outSize - drawW) / 2 + offset.x * ratio;
    const dy = (outSize - drawH) / 2 + offset.y * ratio;

    ctx.drawImage(imageEl, dx, dy, drawW, drawH);
    const dataUrl = outCanvas.toDataURL('image/jpeg', 0.88);
    const base64Data = dataUrl.split(',')[1] || '';
    onCropped({base64Data, mimeType: 'image/jpeg', fileName, previewDataUrl: dataUrl});
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-2 sm:p-4"
      data-no-swipe="true"
    >
      <div
        className="w-full max-w-md max-h-[calc(100dvh-1rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden"
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(e) => {
          e.preventDefault();
          loadFile(e.dataTransfer.files?.[0]);
        }}
      >
        {/* Sticky Top Action Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
          <h3 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">{title}</h3>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2.5 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0]"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={!imageEl}
              onClick={handleExport}
              className="min-h-[32px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3 text-xs font-semibold text-white disabled:opacity-45"
            >
              保存
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col items-center">
          {imageEl ? (
            <>
              <canvas
                ref={previewCanvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-[260px] h-[260px] rounded-md border border-[#F1D6DF] dark:border-[#44343C] cursor-move touch-none"
              />
              <p className="mt-2 text-xs text-[#8C727D] dark:text-[#A48E96]">
                ドラッグで位置を調整・スライダーで拡大縮小できます
              </p>
              <div className="mt-2.5 flex w-full items-center gap-2.5">
                <ZoomOut className="w-4 h-4 text-[#8C727D] shrink-0" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="flex-1 accent-[#D45D79]"
                />
                <ZoomIn className="w-4 h-4 text-[#8C727D] shrink-0" />
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-2.5 text-xs font-medium text-[#B94462] dark:text-[#F29EB2] underline underline-offset-4"
              >
                別の写真を選び直す（ドラッグ＆ドロップ可）
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-48 w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1F171A] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2]/60 dark:hover:bg-[#32262C] transition-colors"
            >
              <Upload className="w-6 h-6 text-[#B94462] dark:text-[#F29EB2]" />
              <span className="text-xs font-medium">写真を選択またはドラッグ＆ドロップ</span>
              <span className="text-xs text-[#8C727D]">選択後、Googleドライブに自動保存されます</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

import { useEffect, useRef } from 'react';

interface WaveformCanvasProps {
  analyser: AnalyserNode | null;
  isRecording: boolean;
  isProcessing: boolean;
}

export function WaveformCanvas({
  analyser,
  isRecording,
  isProcessing,
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Subtle center baseline
      ctx.strokeStyle = 'rgba(143, 179, 164, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();

      if (analyser && isRecording) {
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        analyser.getByteFrequencyData(dataArray);

        const barCount = 48;
        const step = Math.max(1, Math.floor(bufferLength / barCount));
        const barWidth = width / barCount;

        for (let i = 0; i < barCount; i++) {
          const val = dataArray[i * step] / 255;
          const barH = Math.max(4, val * (height * 0.78));
          const x = i * barWidth + barWidth * 0.2;
          const y = (height - barH) / 2;

          ctx.fillStyle = val > 0.6 ? '#fb7185' : '#34d399';
          ctx.beginPath();
          ctx.roundRect(x, y, Math.max(3, barWidth * 0.6), barH, 3);
          ctx.fill();
        }
        animId = requestAnimationFrame(draw);
      }

      ctx.restore();
    };

    draw();

    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [analyser, isRecording]);

  return (
    <div className="waveform-wrap">
      <canvas ref={canvasRef} className="waveform-canvas" />
      {!isRecording && !isProcessing && (
        <span className="waveform-placeholder">
          מוכן להאזנה — לחצו על "הקלט עכשיו" או בחרו דוגמת שמע לבדיקה
        </span>
      )}
      {isProcessing && (
        <span className="waveform-placeholder">מנתח תדרים וקצב נביחות…</span>
      )}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Detection, DetectionType } from "@/lib/detectionTypes";
import { Shield, Sparkles } from "lucide-react";

interface ImageDetectionOverlayProps {
  imageUrl: string;
  detections: Detection[];
  showLabels?: boolean;
  showConfidence?: boolean;
  className?: string;
}

const DETECTION_COLORS: Record<DetectionType, { box: string; fill: string; text: string }> = {
  pothole: {
    box: "rgba(239, 68, 68, 1)",      // red-500
    fill: "rgba(239, 68, 68, 0.15)",   // red-500 with alpha
    text: "#991b1b"                     // red-900
  },
  crack: {
    box: "rgba(59, 130, 246, 1)",      // blue-500
    fill: "rgba(59, 130, 246, 0.2)",   // blue-500 with alpha
    text: "#1e3a8a"                     // blue-900
  },
  waterlogging: {
    box: "rgba(14, 165, 233, 1)",      // sky-500
    fill: "rgba(14, 165, 233, 0.25)",  // sky-500 with alpha
    text: "#0c4a6e"                     // sky-900
  },
  debris: {
    box: "rgba(245, 158, 11, 1)",      // amber-500
    fill: "rgba(245, 158, 11, 0.2)",   // amber-500 with alpha
    text: "#78350f"                     // amber-900
  },
};

export default function ImageDetectionOverlay({
  imageUrl,
  detections,
  showLabels = true,
  showConfidence = true,
  className = "",
}: ImageDetectionOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [imageLoaded, setImageLoaded] = useState(false);

  // Load image and set dimensions
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      if (containerRef.current) {
        const containerWidth = containerRef.current.clientWidth;
        const aspectRatio = img.height / img.width;
        const height = containerWidth * aspectRatio;
        setDimensions({ width: containerWidth, height });
        setImageLoaded(true);
      }
    };
    img.src = imageUrl;
  }, [imageUrl]);

  // Draw detections on canvas
  useEffect(() => {
    if (!imageLoaded || !canvasRef.current || dimensions.width === 0) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Set canvas size
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;

    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Draw each detection
    detections.forEach((detection) => {
      const colors = DETECTION_COLORS[detection.type];

      if (detection.bbox) {
        // Draw bounding box (for potholes, debris)
        const x = detection.bbox.x * canvas.width;
        const y = detection.bbox.y * canvas.height;
        const w = detection.bbox.width * canvas.width;
        const h = detection.bbox.height * canvas.height;

        // Fill
        ctx.fillStyle = colors.fill;
        ctx.fillRect(x, y, w, h);

        // Border
        ctx.strokeStyle = colors.box;
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, w, h);

        // Label
        if (showLabels && detection.label) {
          const labelText = showConfidence
            ? `${detection.label} (${Math.round(detection.confidence * 100)}%)`
            : detection.label;

          // Background
          ctx.font = "bold 12px Inter, system-ui, sans-serif";
          const metrics = ctx.measureText(labelText);
          const padding = 6;
          const labelWidth = metrics.width + padding * 2;
          const labelHeight = 20;

          ctx.fillStyle = colors.box;
          ctx.fillRect(x, y - labelHeight - 4, labelWidth, labelHeight);

          // Text
          ctx.fillStyle = "white";
          ctx.textBaseline = "top";
          ctx.fillText(labelText, x + padding, y - labelHeight - 2);
        }
      } else if (detection.area) {
        // Draw area/polygon (for cracks, waterlogging)
        const points = detection.area.points;
        if (points.length < 2) return;

        // Fill area
        ctx.beginPath();
        ctx.moveTo(points[0].x * canvas.width, points[0].y * canvas.height);
        points.forEach((point) => {
          ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
        });
        ctx.closePath();
        ctx.fillStyle = colors.fill;
        ctx.fill();

        // Draw outline/stroke for cracks
        if (detection.type === "crack") {
          ctx.beginPath();
          ctx.moveTo(points[0].x * canvas.width, points[0].y * canvas.height);
          points.forEach((point) => {
            ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
          });
          ctx.strokeStyle = colors.box;
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.stroke();
        }

        // Label for areas
        if (showLabels && detection.label && points.length > 0) {
          const centerX = points.reduce((sum, p) => sum + p.x, 0) / points.length * canvas.width;
          const centerY = points.reduce((sum, p) => sum + p.y, 0) / points.length * canvas.height;

          const labelText = showConfidence
            ? `${detection.label} (${Math.round(detection.confidence * 100)}%)`
            : detection.label;

          ctx.font = "bold 12px Inter, system-ui, sans-serif";
          const metrics = ctx.measureText(labelText);
          const padding = 6;
          const labelWidth = metrics.width + padding * 2;
          const labelHeight = 20;

          ctx.fillStyle = colors.box;
          ctx.fillRect(centerX - labelWidth / 2, centerY - labelHeight / 2, labelWidth, labelHeight);

          ctx.fillStyle = "white";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(labelText, centerX, centerY);
        }
      }
    });
  }, [detections, dimensions, imageLoaded, showLabels, showConfidence]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Original Image */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt="Road condition"
        className="w-full h-auto rounded-xl object-cover"
        style={{ maxHeight: "400px" }}
        onLoad={() => setImageLoaded(true)}
      />

      {/* Detection Canvas Overlay */}
      {imageLoaded && (
        <canvas
          ref={canvasRef}
          className="absolute top-0 left-0 pointer-events-none rounded-xl"
          style={{ width: dimensions.width, height: dimensions.height }}
        />
      )}

      {/* AI Detection Badge */}
      {detections.length > 0 && (
        <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-sm">
          <Shield size={12} className="text-orange-400" />
          <span className="text-[10px] font-bold text-white">
            AI DETECTED: {detections.length} issue{detections.length > 1 ? "s" : ""}
          </span>
          <Sparkles size={10} className="text-yellow-400" />
        </div>
      )}

      {/* Legend */}
      {detections.length > 0 && (
        <div className="absolute bottom-2 right-2 flex flex-wrap gap-1.5 max-w-[60%] justify-end">
          {Array.from(new Set(detections.map(d => d.type))).map((type) => {
            const colors = DETECTION_COLORS[type as DetectionType];
            const count = detections.filter(d => d.type === type).length;
            return (
              <div
                key={type}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-black/70 backdrop-blur-sm"
              >
                <div
                  className="w-2.5 h-2.5 rounded-sm"
                  style={{ backgroundColor: colors.box }}
                />
                <span className="text-[9px] font-bold text-white capitalize">
                  {type} ({count})
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

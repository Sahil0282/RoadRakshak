/**
 * AI Detection Types for Road Damage Detection
 */

export type DetectionType = "pothole" | "crack" | "waterlogging" | "debris";

export interface BoundingBox {
  x: number;      // top-left x (0-1 normalized)
  y: number;      // top-left y (0-1 normalized)
  width: number;  // width (0-1 normalized)
  height: number; // height (0-1 normalized)
}

export interface CrackArea {
  // Polygon points for crack highlights (normalized 0-1)
  points: Array<{ x: number; y: number }>;
}

export interface Detection {
  id: string;
  type: DetectionType;
  confidence: number; // 0-1
  bbox?: BoundingBox;  // For potholes, debris
  area?: CrackArea;    // For cracks, waterlogging
  label?: string;      // Display label
}

export interface AIDetectionResult {
  detections: Detection[];
  summary: string;  // e.g., "2 potholes, 1 crack detected"
  totalConfidence: number; // Average confidence
}

/**
 * Generate mock detection data for demo purposes.
 * In production, this would come from a real object detection model.
 */
export function generateMockDetections(
  issueType: string,
  severity: string,
  imageWidth: number,
  imageHeight: number
): AIDetectionResult {
  const detections: Detection[] = [];

  // Generate detections based on issue type and severity
  if (issueType === "pothole") {
    const count = severity === "critical" ? 3 : severity === "high" ? 2 : 1;
    for (let i = 0; i < count; i++) {
      detections.push({
        id: `pothole-${i}`,
        type: "pothole",
        confidence: 0.75 + Math.random() * 0.2, // 0.75-0.95
        bbox: {
          x: 0.2 + Math.random() * 0.5,
          y: 0.3 + Math.random() * 0.4,
          width: 0.08 + Math.random() * 0.12,
          height: 0.06 + Math.random() * 0.1,
        },
        label: `Pothole ${i + 1}`,
      });
    }
  }

  if (issueType === "crack") {
    const count = severity === "critical" ? 2 : 1;
    for (let i = 0; i < count; i++) {
      // Generate crack as irregular polygon
      const startX = 0.2 + Math.random() * 0.3;
      const startY = 0.3 + Math.random() * 0.2;
      const points = [];

      // Create a zigzag crack pattern
      for (let j = 0; j < 8; j++) {
        points.push({
          x: startX + (j * 0.08) + (Math.random() - 0.5) * 0.04,
          y: startY + (j * 0.05) + (Math.random() - 0.5) * 0.03,
        });
      }

      detections.push({
        id: `crack-${i}`,
        type: "crack",
        confidence: 0.7 + Math.random() * 0.25,
        area: { points },
        label: `Crack ${i + 1}`,
      });
    }
  }

  if (issueType === "waterlogging") {
    detections.push({
      id: "waterlogging-1",
      type: "waterlogging",
      confidence: 0.8 + Math.random() * 0.15,
      area: {
        points: [
          { x: 0.25, y: 0.4 },
          { x: 0.7, y: 0.45 },
          { x: 0.75, y: 0.75 },
          { x: 0.3, y: 0.7 },
        ],
      },
      label: "Water Accumulation",
    });
  }

  if (issueType === "debris") {
    const count = severity === "high" ? 2 : 1;
    for (let i = 0; i < count; i++) {
      detections.push({
        id: `debris-${i}`,
        type: "debris",
        confidence: 0.7 + Math.random() * 0.2,
        bbox: {
          x: 0.3 + Math.random() * 0.4,
          y: 0.4 + Math.random() * 0.3,
          width: 0.1 + Math.random() * 0.15,
          height: 0.08 + Math.random() * 0.12,
        },
        label: `Debris ${i + 1}`,
      });
    }
  }

  // Calculate summary
  const typeCounts: Record<string, number> = {};
  detections.forEach((d) => {
    typeCounts[d.type] = (typeCounts[d.type] || 0) + 1;
  });

  const summaryParts = Object.entries(typeCounts).map(
    ([type, count]) => `${count} ${type}${count > 1 ? "s" : ""}`
  );

  const summary = detections.length > 0
    ? summaryParts.join(", ") + " detected"
    : "No detections";

  const totalConfidence = detections.length > 0
    ? detections.reduce((sum, d) => sum + d.confidence, 0) / detections.length
    : 0;

  return {
    detections,
    summary,
    totalConfidence,
  };
}

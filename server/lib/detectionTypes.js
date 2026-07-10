/**
 * AI Detection Types for Road Damage Detection
 *
 * Ported from road-health-system/src/lib/detectionTypes.ts.
 * Only TypeScript type/interface declarations and inline annotations were removed;
 * they are preserved below as JSDoc typedefs for documentation. No runtime logic changed.
 *
 * @typedef {"pothole"|"crack"|"waterlogging"|"debris"} DetectionType
 *
 * @typedef {Object} BoundingBox
 * @property {number} x       top-left x (0-1 normalized)
 * @property {number} y       top-left y (0-1 normalized)
 * @property {number} width   width (0-1 normalized)
 * @property {number} height  height (0-1 normalized)
 *
 * @typedef {Object} CrackArea
 * @property {Array<{x:number,y:number}>} points  Polygon points (normalized 0-1)
 *
 * @typedef {Object} Detection
 * @property {string} id
 * @property {DetectionType} type
 * @property {number} confidence  0-1
 * @property {BoundingBox} [bbox]  For potholes, debris
 * @property {CrackArea} [area]    For cracks, waterlogging
 * @property {string} [label]      Display label
 *
 * @typedef {Object} AIDetectionResult
 * @property {Detection[]} detections
 * @property {string} summary          e.g., "2 potholes, 1 crack detected"
 * @property {number} totalConfidence  Average confidence
 */

/**
 * Generate mock detection data for demo purposes.
 * In production, this would come from a real object detection model.
 * @param {string} issueType
 * @param {string} severity
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @returns {AIDetectionResult}
 */
export function generateMockDetections(
  issueType,
  severity,
  imageWidth,
  imageHeight
) {
  const detections = [];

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
  const typeCounts = {};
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

import { shareImage } from "@/lib/og";
export const alt = "The Bait & Switch Fishing Club";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export default function Image() {
  return shareImage("Free outings in Maryland", "Come fish with us", ["Beginner-friendly fishing with men to do the gross bits."]);
}

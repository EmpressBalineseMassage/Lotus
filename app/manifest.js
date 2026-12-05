// Lets the team add LOTUS to the phone's home screen (needed for notifications on iPhone).
export default function manifest() {
  return {
    name: "LOTUS by Empress", short_name: "LOTUS", start_url: "/me", scope: "/", display: "standalone",
    background_color: "#faf7f4", theme_color: "#3a2621",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }],
  };
}

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "images.igdb.com" },
      { protocol: "https", hostname: "image.api.playstation.com" },
      { protocol: "https", hostname: "psnobj.prod.dl.playstation.net" },
      { protocol: "https", hostname: "dlassets-ssl.xboxlive.com" },
      { protocol: "https", hostname: "store-images.s-microsoft.com" },
      { protocol: "https", hostname: "images-eds-ssl.xboxlive.com" },
    ],
  },
};

export default nextConfig;

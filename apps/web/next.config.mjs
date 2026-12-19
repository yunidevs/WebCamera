/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@vynk/shared", "@vynk/types", "@vynk/validation"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
};

export default nextConfig;

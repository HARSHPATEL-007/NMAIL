/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@n0va/shared'],
  experimental: {
    serverActions: true,
  },
};

module.exports = nextConfig;

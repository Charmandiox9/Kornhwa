import path from "node:path";

const api = process.env.API_ORIGIN || "http://127.0.0.1:4000";
const media = process.env.MEDIA_ORIGIN;
export default {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"),
  devIndicators: false,
  experimental: {
    proxyClientMaxBodySize: "160mb",
  },
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [
        {
          source: "/media/demo/:file",
          destination: media ? media + "/media/demo/:file" : "/art/:file",
        },
        {
          source: "/media/pages/:id",
          destination: (media || api + "/api") + "/media/pages/:id",
        },
      ],
      fallback: [{ source: "/api/:path*", destination: api + "/api/:path*" }],
    };
  },
};

import { defineConfig } from "vitepress";

export default defineConfig({
  title: "Berkelium IO",
  description:
    "Lightweight desktop control plane for running AI models locally with Google AI Edge LiteRT-LM.",
  base: "/",
  cleanUrls: true,
  lastUpdated: true,

  head: [
    ["link", { rel: "icon", type: "image/png", href: "/app-icon.png" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:title", content: "Berkelium IO" }],
    [
      "meta",
      {
        property: "og:description",
        content:
          "Lightweight desktop control plane for running AI models locally with Google AI Edge LiteRT-LM.",
      },
    ],
    ["meta", { property: "og:url", content: "https://berkelium.io" }],
    [
      "meta",
      { property: "og:image", content: "https://berkelium.io/app-icon.png" },
    ],
  ],

  themeConfig: {
    logo: "/app-icon.png",
    siteTitle: "Berkelium IO",

    nav: [
      { text: "Download", link: "/download" },
      { text: "Guide", link: "/guide/getting-started" },
      { text: "Architecture", link: "/architecture/overview" },
      { text: "Local API", link: "/api/openai-proxy" },
      {
        text: "Releases",
        link: "https://github.com/BerkeliumLabs/berkelium-io/releases",
      },
    ],

    sidebar: [
      {
        text: "Getting Started",
        items: [
          { text: "Download & Install", link: "/download" },
          { text: "Quick Start", link: "/guide/getting-started" },
          { text: "App Features", link: "/guide/features" },
        ],
      },
      {
        text: "Architecture & API",
        items: [
          { text: "System Overview", link: "/architecture/overview" },
          { text: "OpenAI-Compatible Proxy", link: "/api/openai-proxy" },
        ],
      },
    ],

    socialLinks: [
      {
        icon: "github",
        link: "https://github.com/BerkeliumLabs/berkelium-io",
      },
    ],

    search: {
      provider: "local",
    },

    editLink: {
      pattern:
        "https://github.com/BerkeliumLabs/berkelium-io/edit/main/docs/:path",
      text: "Edit this page on GitHub",
    },

    footer: {
      message: "Built by BerkeliumLabs for Google AI Edge LiteRT-LM.",
      copyright: "Copyright © 2026 BerkeliumLabs",
    },
  },
});

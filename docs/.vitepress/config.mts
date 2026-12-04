import { defineConfig } from "vitepress";

export default defineConfig({
  title: "Berkelium CLI",
  description:
    "Rust CLI for installing and managing LiteRT-LM models and serving them through a local OpenAI-compatible API.",
  base: "/",
  cleanUrls: true,
  lastUpdated: true,

  head: [
    ["link", { rel: "icon", type: "image/png", href: "/app-icon.png" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:title", content: "Berkelium CLI" }],
    [
      "meta",
      {
        property: "og:description",
        content:
          "Rust CLI for installing and managing LiteRT-LM models and serving them through a local OpenAI-compatible API.",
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
    siteTitle: "Berkelium CLI",

    nav: [
      { text: "Install", link: "/download" },
      { text: "CLI Guide", link: "/guide/getting-started" },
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
          { text: "Install Berkelium", link: "/download" },
          { text: "CLI Quick Start", link: "/guide/getting-started" },
          { text: "CLI Capabilities", link: "/guide/features" },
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
      message: "A Rust CLI for Google's LiteRT-LM engine.",
      copyright: "Copyright © 2026 BerkeliumLabs",
    },
  },
});

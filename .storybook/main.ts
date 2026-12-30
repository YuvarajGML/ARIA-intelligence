import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  stories: ["../src/components/redesign/*.stories.tsx"],
  framework: {
    name: "@storybook/react-vite",
    // The app's Vite config boots TanStack Start, which Storybook does not need.
    options: { builder: { viteConfigPath: ".storybook/vite.config.ts" } },
  },
  core: { disableTelemetry: true },
};
export default config;

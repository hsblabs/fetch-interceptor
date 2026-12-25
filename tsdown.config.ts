import { defineConfig } from "tsdown";

export default defineConfig({
	entry: ["src/index.ts"],
	target: "es2022",
	format: "esm",
	outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
	// Declaration maps would point at sources that are not published.
	dts: { sourcemap: false },
	sourcemap: true,
	minify: true,
	exports: true,
});

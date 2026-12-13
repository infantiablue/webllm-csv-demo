# Orders, plotted

A single-page CSV dashboard that compares JSON tool calls and structural tags with WebLLM. The model proposes a chart. JavaScript validates the call, reads the CSV, and calculates the values.

## Run locally

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://localhost:8000>. No build step, package install, or API key is needed. You can also open `index.html` directly in desktop Chrome.

1. Run **Weekly revenue, excluding refunds** in replay. The sample total is **$3,099**. Change formats and run it again. Replay uses prewritten calls and does not fetch a model.
2. Upload `examples/sales.csv`. Try **`plot SALES daily`**. The sample daily totals are **9.00** and **7.00**.
3. Expand **Use a live WebLLM model**, enable inference, and select a Qwen model. Run the same prompt with both **JSON tool call** and **Structural tags**. Inspect the returned text and the chart values.
4. Reset to the sample orders and try **Remove refund rows**. The app previews the edit and waits for approval. It never overwrites the input file.

Live inference uses WebLLM 0.2.89 and requires WebGPU with `shader-f16`. It downloads approximately 278 MB, 869 MB or 2.37 GB of model weights, depending on the selection. No CSV rows are sent to the model; the model gets column names, inferred types and your prompt. The demo does not use WebLLM's built-in `tools` API.

## Project layout

- `index.html` — page markup and controls.
- `style.css` — layout and visual styles.
- `orders.js` — CSV parsing, chart calculations, and tool-call validation.
- `app.js` — browser events, chart rendering, and on-demand WebLLM inference.
- `examples/` — sample CSV and a runnable format comparison.

Keep the page, stylesheet, and scripts in the same folder when opening `index.html` directly. The local scripts load without a build step; WebLLM is still imported only when you run a live request.

## Tests

```sh
node --test
node examples/compare-formats.mjs
```

The first command tests the dashboard's parsing and validation. The second runs the article's decoding and aggregation example without a model.

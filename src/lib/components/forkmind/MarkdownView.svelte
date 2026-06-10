<script lang="ts">
	import { browser } from '$app/environment';
	import hljs from 'highlight.js';
	import 'highlight.js/styles/github.css';
	import katex from 'katex';
	import { marked, Renderer } from 'marked';
	import { tick } from 'svelte';
	import 'katex/dist/katex.min.css';

	type Props = {
		content: string;
		nodeId: string;
	};

	let { content, nodeId }: Props = $props();
	let containerRef = $state<HTMLElement | null>(null);
	let html = $state('');
	let renderVersion = 0;

	const escapeHtml = (value: string) =>
		value
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');

	const markdownRenderer = new Renderer();
	markdownRenderer.code = ({ text, lang }: Parameters<Renderer['code']>[0]) => {
		const language = lang?.trim().split(/\s+/)[0] ?? '';
		const highlighted =
			language && hljs.getLanguage(language)
				? hljs.highlight(text, { language, ignoreIllegals: true })
				: hljs.highlightAuto(text);
		const languageClass = highlighted.language ?? language;
		const codeClass = ['hljs', languageClass ? `language-${escapeHtml(languageClass)}` : '']
			.filter(Boolean)
			.join(' ');

		return `<pre><code class="${codeClass}">${highlighted.value}</code></pre>`;
	};

	function collectToken<T>(collection: T[], value: T, prefix: string) {
		const token = `FORKMIND_${prefix}_${collection.length}_TOKEN`;
		collection.push(value);
		return token;
	}

	function renderMath(source: string) {
		const mathBlocks: string[] = [];
		const inlineMath: string[] = [];
		let next = source.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expression: string) =>
			collectToken(
				mathBlocks,
				katex.renderToString(expression.trim(), {
					displayMode: true,
					throwOnError: false,
					output: 'htmlAndMathml'
				}),
				'MATH_BLOCK'
			)
		);

		next = next.replace(/\$([^$\n]+?)\$/g, (_match, expression: string) =>
			collectToken(
				inlineMath,
				katex.renderToString(expression.trim(), {
					displayMode: false,
					throwOnError: false,
					output: 'htmlAndMathml'
				}),
				'MATH_INLINE'
			)
		);

		return { source: next, mathBlocks, inlineMath };
	}

	function renderMarkdown(source: string) {
		const diagrams: string[] = [];
		const withoutDiagrams = source.replace(
			/```mermaid\s*([\s\S]*?)```/gi,
			(_match, diagram: string) => collectToken(diagrams, diagram.trim(), 'MERMAID')
		);
		const math = renderMath(withoutDiagrams);
		let rendered = marked.parse(math.source, {
			async: false,
			breaks: true,
			gfm: true,
			renderer: markdownRenderer
		}) as string;

		for (const [index, diagram] of diagrams.entries()) {
			const token = `FORKMIND_MERMAID_${index}_TOKEN`;
			const diagramHtml = `<pre class="mermaid" data-forkmind-mermaid="true">${escapeHtml(diagram)}</pre>`;
			rendered = rendered.replaceAll(`<p>${token}</p>`, diagramHtml).replaceAll(token, diagramHtml);
		}

		for (const [index, block] of math.mathBlocks.entries()) {
			const token = `FORKMIND_MATH_BLOCK_${index}_TOKEN`;
			const blockHtml = `<div class="math-block">${block}</div>`;
			rendered = rendered.replaceAll(`<p>${token}</p>`, blockHtml).replaceAll(token, blockHtml);
		}

		for (const [index, inline] of math.inlineMath.entries()) {
			rendered = rendered.replaceAll(`FORKMIND_MATH_INLINE_${index}_TOKEN`, inline);
		}

		return rendered;
	}

	async function updateRenderedHtml(source: string) {
		const version = ++renderVersion;
		const DOMPurify = (await import('dompurify')).default;
		const rendered = renderMarkdown(source);
		if (version !== renderVersion) return;

		html = DOMPurify.sanitize(rendered, {
			USE_PROFILES: { html: true, mathMl: true }
		});

		await tick();
		if (version !== renderVersion || !containerRef) return;

		const mermaidNodes = Array.from(
			containerRef.querySelectorAll<HTMLElement>('[data-forkmind-mermaid="true"]')
		);
		if (mermaidNodes.length === 0) return;

		const mermaid = (await import('mermaid')).default;
		mermaid.initialize({
			startOnLoad: false,
			securityLevel: 'strict',
			theme: 'default'
		});
		const svgPurify = (await import('dompurify')).default;

		await Promise.all(
			mermaidNodes.map(async (node, index) => {
				const sourceText = node.textContent?.trim();
				if (!sourceText) return;
				try {
					const id = `forkmind-${nodeId.replace(/[^a-z0-9_-]/gi, '-')}-${version}-${index}`;
					const result = await mermaid.render(id, sourceText);
					node.innerHTML = svgPurify.sanitize(result.svg, {
						USE_PROFILES: { svg: true, svgFilters: true }
					});
					node.classList.add('rendered');
				} catch (error) {
					node.classList.add('mermaid-error');
					node.textContent = error instanceof Error ? error.message : 'Mermaid render failed.';
				}
			})
		);
	}

	$effect(() => {
		if (!browser) return;
		void updateRenderedHtml(content);
	});
</script>

<div class="markdown-view" bind:this={containerRef}>
	{@html html}
</div>

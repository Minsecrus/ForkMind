<script lang="ts">
	import {
		Bot,
		Brain,
		Download,
		Hand,
		Info,
		LocateFixed,
		MousePointer2,
		RefreshCcw,
		Search,
		Upload,
		X,
		ZoomIn,
		ZoomOut
	} from '@lucide/svelte';
	import { DEFAULT_OPENAI_BASE_URL, DEFAULT_OPENAI_MODEL } from '$lib/forkmind/constants';
	import type { AiProviderSettings, CanvasMode } from '$lib/forkmind/types';

	type Props = {
		projectName: string;
		nodeCount: number;
		edgeCount: number;
		aiSettings: AiProviderSettings;
		apiKey: string;
		availableModels: string[];
		modelDiscoveryState: 'idle' | 'loading' | 'failed';
		canvasMode: CanvasMode;
		zoomPercent: number;
		onProjectNameInput: (value: string) => void;
		onAiProviderChange: (provider: AiProviderSettings['provider']) => void;
		onAiBaseURLInput: (baseURL: string) => void;
		onAiApiKeyInput: (apiKey: string) => void;
		onAiModelInput: (model: string) => void;
		onAiTemperatureInput: (value: string) => void;
		onAiMaxTokensInput: (value: string) => void;
		onDiscoverModels: () => void;
		onCanvasModeChange: (mode: CanvasMode) => void;
		onZoomBy: (delta: number) => void;
		onResetViewport: () => void;
		onImport: () => void;
		onExport: () => void;
		onResetProject: () => void;
	};

	let {
		projectName,
		nodeCount,
		edgeCount,
		aiSettings,
		apiKey,
		availableModels,
		modelDiscoveryState,
		canvasMode,
		zoomPercent,
		onProjectNameInput,
		onAiProviderChange,
		onAiBaseURLInput,
		onAiApiKeyInput,
		onAiModelInput,
		onAiTemperatureInput,
		onAiMaxTokensInput,
		onDiscoverModels,
		onCanvasModeChange,
		onZoomBy,
		onResetViewport,
		onImport,
		onExport,
		onResetProject
	}: Props = $props();

	let infoOpen = $state(false);
</script>

<header class="topbar">
	<div class="brand">
		<div class="brand-mark" aria-hidden="true">
			<Brain size={22} strokeWidth={2.1} />
		</div>
		<div class="brand-copy">
			<input
				aria-label="项目名称"
				value={projectName}
				oninput={(event) => onProjectNameInput(event.currentTarget.value)}
			/>
			<span>{nodeCount} 个节点 / {edgeCount} 条连接</span>
		</div>
	</div>

	<div class="topbar-actions">
		<div class="ai-controls nav-ai" aria-label="AI 模型设置">
			<Bot size={17} />
			<select
				aria-label="AI provider"
				value={aiSettings.provider}
				onchange={(event) =>
					onAiProviderChange(event.currentTarget.value as AiProviderSettings['provider'])}
			>
				<option value="mock">Mock</option>
				<option value="openai-compatible">OpenAI</option>
			</select>
			{#if aiSettings.provider === 'openai-compatible'}
				<details class="ai-settings-popover">
					<summary title="OpenAI-compatible 设置">
						<span>{aiSettings.model || DEFAULT_OPENAI_MODEL}</span>
					</summary>
					<div class="ai-settings-panel">
						<label>
							<span>Base URL</span>
							<input
								aria-label="OpenAI-compatible base URL"
								value={aiSettings.baseURL || DEFAULT_OPENAI_BASE_URL}
								placeholder={DEFAULT_OPENAI_BASE_URL}
								oninput={(event) => onAiBaseURLInput(event.currentTarget.value)}
							/>
						</label>
						<label>
							<span>API key</span>
							<input
								aria-label="OpenAI-compatible API key"
								value={apiKey}
								type="password"
								autocomplete="off"
								placeholder="sk-..."
								oninput={(event) => onAiApiKeyInput(event.currentTarget.value)}
							/>
						</label>
						<div class="model-row">
							<label>
								<span>Model</span>
								<input
									aria-label="OpenAI-compatible model"
									value={aiSettings.model}
									list="forkmind-openai-models"
									placeholder={DEFAULT_OPENAI_MODEL}
									oninput={(event) => onAiModelInput(event.currentTarget.value)}
								/>
							</label>
							<button
								type="button"
								class:loading={modelDiscoveryState === 'loading'}
								title="读取服务端可用模型"
								onclick={onDiscoverModels}
								disabled={modelDiscoveryState === 'loading'}
							>
								<Search size={16} />
							</button>
						</div>
						<datalist id="forkmind-openai-models">
							{#each availableModels as model}
								<option value={model}></option>
							{/each}
						</datalist>
						<div class="numeric-row">
							<label>
								<span>Temperature</span>
								<input
									aria-label="OpenAI-compatible temperature"
									value={aiSettings.temperature ?? ''}
									inputmode="decimal"
									placeholder="default"
									oninput={(event) => onAiTemperatureInput(event.currentTarget.value)}
								/>
							</label>
							<label>
								<span>Max tokens</span>
								<input
									aria-label="OpenAI-compatible max tokens"
									value={aiSettings.maxTokens ?? ''}
									inputmode="numeric"
									placeholder="default"
									oninput={(event) => onAiMaxTokensInput(event.currentTarget.value)}
								/>
							</label>
						</div>
					</div>
				</details>
			{/if}
		</div>

		<div class="segmented nav-mode" aria-label="画布模式">
			<button
				type="button"
				class:active={canvasMode === 'select'}
				title="选择与框选"
				onclick={() => onCanvasModeChange('select')}
			>
				<MousePointer2 size={17} />
			</button>
			<button
				type="button"
				class:active={canvasMode === 'move'}
				title="拖动画布"
				onclick={() => onCanvasModeChange('move')}
			>
				<Hand size={17} />
			</button>
		</div>

		<button type="button" class="icon-button nav-zoom" title="缩小" onclick={() => onZoomBy(-0.1)}>
			<ZoomOut size={18} />
		</button>
		<span class="zoom-readout nav-zoom">{zoomPercent}%</span>
		<button type="button" class="icon-button nav-zoom" title="放大" onclick={() => onZoomBy(0.1)}>
			<ZoomIn size={18} />
		</button>
		<button type="button" class="icon-button nav-view" title="全图" onclick={onResetViewport}>
			<LocateFixed size={18} />
		</button>
		<button type="button" class="icon-button nav-file" title="导入项目" onclick={onImport}>
			<Upload size={18} />
		</button>
		<button type="button" class="icon-button nav-file" title="导出 project.json" onclick={onExport}>
			<Download size={18} />
		</button>
		<button
			type="button"
			class="icon-button danger nav-reset"
			title="重置画布"
			onclick={onResetProject}
		>
			<RefreshCcw size={18} />
		</button>
		<button
			type="button"
			class="icon-button nav-info"
			title="关于 ForkMind"
			onclick={() => (infoOpen = true)}
		>
			<Info size={18} />
		</button>
	</div>

	{#if infoOpen}
		<div
			class="info-modal-backdrop"
			role="presentation"
			onclick={(event) => {
				if (event.currentTarget === event.target) infoOpen = false;
			}}
		>
			<div class="info-modal" role="dialog" aria-modal="true" aria-labelledby="forkmind-info-title">
				<header class="info-modal-head">
					<div>
						<h2 id="forkmind-info-title">ForkMind</h2>
						<p>分支式 AI 思维画布</p>
					</div>
					<button type="button" title="关闭" onclick={() => (infoOpen = false)}>
						<X size={17} />
					</button>
				</header>

				<div class="info-modal-body">
					<p>
						ForkMind 用节点和分支组织提问、回复、系统提示词、引用和附件，让不同思路可以并行展开。
					</p>
					<p>项目默认保存在浏览器本地；OpenAI-compatible 设置和 API key 也只存于当前浏览器。</p>
					<p>点击节点卡片左上角头像可以选中节点，拖动左上角头像可以拖拽节点。</p>
					<a
						class="github-link"
						href="https://github.com/Minsecrus/ForkMind"
						target="_blank"
						rel="noreferrer"
					>
						<span>https://github.com/Minsecrus/ForkMind</span>
					</a>
				</div>
			</div>
		</div>
	{/if}
</header>

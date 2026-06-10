<script lang="ts">
	import { browser } from '$app/environment';
	import Minimap from './Minimap.svelte';
	import NodeCard from './NodeCard.svelte';
	import TopBar from './TopBar.svelte';
	import {
		AI_SECRET_STORAGE_KEY,
		DEFAULT_OPENAI_BASE_URL,
		DEFAULT_OPENAI_MODEL,
		MAX_ZOOM,
		MIN_ZOOM,
		NODE_GAP_X,
		NODE_GAP_Y,
		STORAGE_KEY,
		WORLD_SIZE
	} from '$lib/forkmind/constants';
	import {
		buildContextPreview,
		buildMinimapModel,
		clamp,
		edgeClass,
		edgePath,
		findBranchAnchor,
		findPath,
		getChildren,
		getNode as findNode,
		getNodeSize,
		getUserForAssistant,
		getWorldBounds
	} from '$lib/forkmind/graph';
	import {
		createEdge,
		createInitialProject,
		createNode,
		ensureStartNode,
		normalizeProject,
		now,
		readAttachment
	} from '$lib/forkmind/project';
	import {
		discoverOpenAICompatibleModels,
		streamOpenAICompatibleReply
	} from '$lib/forkmind/openaiCompatible';
	import type {
		AiProviderSettings,
		AiReplyRequest,
		AiSecrets,
		AiState,
		CanvasMode,
		ContextPreview,
		DragState,
		ForkMindNode,
		ForkMindProject
	} from '$lib/forkmind/types';
	import { onMount } from 'svelte';

	let canvasRef = $state<HTMLElement | null>(null);
	let attachmentInputRef = $state<HTMLInputElement | null>(null);
	let importInputRef = $state<HTMLInputElement | null>(null);
	let loadedFromStorage = $state(false);
	let canvasMode = $state<CanvasMode>('move');
	let project = $state<ForkMindProject>(createInitialProject());
	let selectedNodeIds = $state<string[]>([]);
	let lastSelectedNodeId = $state<string | null>(null);
	let activeAttachmentNodeId = $state<string | null>(null);
	let dragState = $state<DragState | null>(null);
	let canvasSize = $state({ width: 1200, height: 760 });
	let aiStatus = $state<Record<string, AiState>>({});
	let aiSecrets = $state<AiSecrets>({});
	let availableModels = $state<string[]>([]);
	let modelDiscoveryState = $state<'idle' | 'loading' | 'failed'>('idle');

	let activeNodeId = $derived(selectedNodeIds[selectedNodeIds.length - 1] ?? null);
	let minimap = $derived(buildMinimapModel(project, canvasSize, selectedNodeIds));
	let selectionBox = $derived.by(() => {
		if (!dragState || dragState.type !== 'box') return null;
		const left = Math.min(dragState.startWorld.x, dragState.currentWorld.x);
		const top = Math.min(dragState.startWorld.y, dragState.currentWorld.y);
		const width = Math.abs(dragState.currentWorld.x - dragState.startWorld.x);
		const height = Math.abs(dragState.currentWorld.y - dragState.startWorld.y);
		return { left, top, width, height };
	});

	onMount(() => {
		if (browser) {
			const saved = localStorage.getItem(STORAGE_KEY);
			if (saved) {
				try {
					project = normalizeProject(JSON.parse(saved));
				} catch {
					project = createInitialProject();
				}
			}
			const savedSecrets = localStorage.getItem(AI_SECRET_STORAGE_KEY);
			if (savedSecrets) {
				try {
					aiSecrets = JSON.parse(savedSecrets) as AiSecrets;
				} catch {
					aiSecrets = {};
				}
			}
			loadedFromStorage = true;
		}

		const updateCanvasSize = () => {
			if (!canvasRef) return;
			const rect = canvasRef.getBoundingClientRect();
			canvasSize = { width: rect.width, height: rect.height };
		};

		updateCanvasSize();
		const resizeObserver = new ResizeObserver(updateCanvasSize);
		if (canvasRef) resizeObserver.observe(canvasRef);

		window.addEventListener('pointermove', handlePointerMove);
		window.addEventListener('pointerup', handlePointerUp);
		window.addEventListener('keydown', handleKeydown);

		return () => {
			resizeObserver.disconnect();
			window.removeEventListener('pointermove', handlePointerMove);
			window.removeEventListener('pointerup', handlePointerUp);
			window.removeEventListener('keydown', handleKeydown);
		};
	});

	$effect(() => {
		if (!browser || !loadedFromStorage) return;
		localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
	});

	$effect(() => {
		if (!browser || !loadedFromStorage) return;
		localStorage.setItem(AI_SECRET_STORAGE_KEY, JSON.stringify(aiSecrets));
	});

	$effect(() => {
		if (!browser) return;
		document.body.classList.toggle('dragging-canvas', dragState !== null);
		return () => document.body.classList.remove('dragging-canvas');
	});

	$effect(() => {
		if (!loadedFromStorage) return;
		const normalizedNodes = ensureStartNode(project.nodes);
		if (normalizedNodes !== project.nodes) {
			project.nodes = normalizedNodes;
			touchProject();
		}
	});

	function touchProject() {
		project.updatedAt = now();
	}

	function getNode(nodeId: string | null | undefined) {
		return findNode(project, nodeId);
	}

	function updateProjectName(value: string) {
		project.name = value || '未命名 ForkMind 项目';
		touchProject();
	}

	function parseOptionalNumber(value: string) {
		const normalized = value.trim();
		if (!normalized) return undefined;
		const parsed = Number(normalized);
		return Number.isFinite(parsed) ? parsed : undefined;
	}

	function parseOptionalInteger(value: string) {
		const parsed = parseOptionalNumber(value);
		if (typeof parsed !== 'number') return undefined;
		return Math.max(1, Math.floor(parsed));
	}

	function updateOpenAISettings(partial: Partial<Extract<AiProviderSettings, { provider: 'openai-compatible' }>>) {
		const current =
			project.settings.ai.provider === 'openai-compatible'
				? project.settings.ai
				: {
						provider: 'openai-compatible' as const,
						baseURL: DEFAULT_OPENAI_BASE_URL,
						model: DEFAULT_OPENAI_MODEL
					};

		project.settings.ai = {
			...current,
			...partial,
			provider: 'openai-compatible'
		};
		project.settings.mockAI = false;
		touchProject();
	}

	function updateAiProvider(provider: AiProviderSettings['provider']) {
		project.settings.ai =
			provider === 'openai-compatible'
				? {
						provider,
						baseURL:
							project.settings.ai.provider === 'openai-compatible'
								? project.settings.ai.baseURL
								: DEFAULT_OPENAI_BASE_URL,
						model:
							project.settings.ai.provider === 'openai-compatible'
								? project.settings.ai.model
								: DEFAULT_OPENAI_MODEL,
						temperature:
							project.settings.ai.provider === 'openai-compatible'
								? project.settings.ai.temperature
								: undefined,
						maxTokens:
							project.settings.ai.provider === 'openai-compatible'
								? project.settings.ai.maxTokens
								: undefined
					}
				: { provider: 'mock' };
		project.settings.mockAI = provider === 'mock';
		touchProject();
	}

	function updateAiBaseURL(baseURL: string) {
		updateOpenAISettings({ baseURL });
	}

	function updateAiApiKey(apiKey: string) {
		aiSecrets = { ...aiSecrets, openAICompatibleApiKey: apiKey };
	}

	function updateAiModel(model: string) {
		updateOpenAISettings({ model });
	}

	function updateAiTemperature(value: string) {
		updateOpenAISettings({ temperature: parseOptionalNumber(value) });
	}

	function updateAiMaxTokens(value: string) {
		updateOpenAISettings({ maxTokens: parseOptionalInteger(value) });
	}

	async function discoverModels() {
		if (modelDiscoveryState === 'loading') return;
		modelDiscoveryState = 'loading';

		try {
			const settings =
				project.settings.ai.provider === 'openai-compatible' ? project.settings.ai : null;
			const models = await discoverOpenAICompatibleModels(fetch, {
					baseURL: settings?.baseURL,
					apiKey: aiSecrets.openAICompatibleApiKey
			});

			availableModels = models
				.map((model) => model.id)
				.filter((id): id is string => Boolean(id));
			if (project.settings.ai.provider === 'openai-compatible' && !project.settings.ai.model) {
				updateAiModel(availableModels[0] ?? DEFAULT_OPENAI_MODEL);
			}
			modelDiscoveryState = 'idle';
		} catch (error) {
			modelDiscoveryState = 'failed';
			window.alert(error instanceof Error ? error.message : '模型列表获取失败。');
		}
	}

	function updateNodeTitle(nodeId: string, value: string) {
		const node = getNode(nodeId);
		if (!node) return;
		node.title = value;
		node.updatedAt = now();
		touchProject();
	}

	function updateNodeContent(nodeId: string, value: string) {
		const node = getNode(nodeId);
		if (!node) return;
		node.content = value;
		node.updatedAt = now();
		touchProject();
	}

	function screenToWorld(clientX: number, clientY: number) {
		const rect = canvasRef?.getBoundingClientRect();
		const localX = clientX - (rect?.left ?? 0);
		const localY = clientY - (rect?.top ?? 0);
		return {
			x: (localX - project.viewport.x) / project.viewport.zoom,
			y: (localY - project.viewport.y) / project.viewport.zoom
		};
	}

	function setSelection(ids: string[]) {
		selectedNodeIds = Array.from(new Set(ids));
		lastSelectedNodeId = selectedNodeIds[selectedNodeIds.length - 1] ?? lastSelectedNodeId;
	}

	function toggleSelection(nodeId: string) {
		if (selectedNodeIds.includes(nodeId)) {
			selectedNodeIds = selectedNodeIds.filter((id) => id !== nodeId);
		} else {
			selectedNodeIds = [...selectedNodeIds, nodeId];
			lastSelectedNodeId = nodeId;
		}
	}

	function selectPathTo(nodeId: string, additive: boolean) {
		if (!lastSelectedNodeId || lastSelectedNodeId === nodeId) {
			setSelection(additive ? [...selectedNodeIds, nodeId] : [nodeId]);
			return;
		}

		const path = findPath(project, lastSelectedNodeId, nodeId);
		if (path.length === 0) {
			setSelection(additive ? [...selectedNodeIds, nodeId] : [nodeId]);
			return;
		}

		setSelection(additive ? [...selectedNodeIds, ...path] : path);
	}

	function handleNodePointerDown(event: PointerEvent, nodeId: string) {
		if (event.button !== 0) return;
		const target = event.target as HTMLElement;
		if (
			target.closest(
				'input, textarea, button, .attachment-list, .reference-list, .node-actions, .follow-up-box'
			)
		) {
			return;
		}
		event.stopPropagation();
		window.getSelection()?.removeAllRanges();
		const world = screenToWorld(event.clientX, event.clientY);

		if (event.shiftKey) {
			selectPathTo(nodeId, event.ctrlKey || event.metaKey);
		} else if (event.ctrlKey || event.metaKey) {
			toggleSelection(nodeId);
		} else if (!selectedNodeIds.includes(nodeId)) {
			setSelection([nodeId]);
		}

		const nodeIds = selectedNodeIds.includes(nodeId) ? [...selectedNodeIds] : [nodeId];
		const startPositions = Object.fromEntries(
			nodeIds.map((id) => {
				const node = getNode(id);
				return [id, node ? { ...node.position } : { x: 0, y: 0 }];
			})
		);

		dragState = {
			type: 'node',
			pointerId: event.pointerId,
			startClient: { x: event.clientX, y: event.clientY },
			startWorld: world,
			nodeIds,
			startPositions,
			moved: false
		};
	}

	function handleCanvasPointerDown(event: PointerEvent) {
		if (event.button !== 0) return;
		const target = event.target as HTMLElement;
		if (target.closest('.node-card') || target.closest('button') || target.closest('input') || target.closest('details')) return;

		window.getSelection()?.removeAllRanges();
		dragState = {
			type: 'pan',
			pointerId: event.pointerId,
			startClient: { x: event.clientX, y: event.clientY },
			startViewport: { ...project.viewport }
		};
	}

	function handlePointerMove(event: PointerEvent) {
		if (!dragState || dragState.pointerId !== event.pointerId) return;
		event.preventDefault();

		if (dragState.type === 'node') {
			const world = screenToWorld(event.clientX, event.clientY);
			const dx = world.x - dragState.startWorld.x;
			const dy = world.y - dragState.startWorld.y;
			const clientDistance = Math.hypot(
				event.clientX - dragState.startClient.x,
				event.clientY - dragState.startClient.y
			);
			dragState.moved = dragState.moved || clientDistance > 3;

			for (const nodeId of dragState.nodeIds) {
				const node = getNode(nodeId);
				const start = dragState.startPositions[nodeId];
				if (!node || !start) continue;
				node.position.x = Math.round(start.x + dx);
				node.position.y = Math.round(start.y + dy);
				node.updatedAt = now();
			}
			touchProject();
			return;
		}

		if (dragState.type === 'pan') {
			project.viewport.x = dragState.startViewport.x + event.clientX - dragState.startClient.x;
			project.viewport.y = dragState.startViewport.y + event.clientY - dragState.startClient.y;
			touchProject();
			return;
		}

		const world = screenToWorld(event.clientX, event.clientY);
		const distance = Math.hypot(world.x - dragState.startWorld.x, world.y - dragState.startWorld.y);
		dragState.currentWorld = world;
		dragState.moved = dragState.moved || distance > 5;
	}

	function handlePointerUp(event: PointerEvent) {
		if (!dragState || dragState.pointerId !== event.pointerId) return;

		if (dragState.type === 'box') {
			if (!dragState.moved) {
				if (!dragState.additive) setSelection([]);
			} else {
				const left = Math.min(dragState.startWorld.x, dragState.currentWorld.x);
				const top = Math.min(dragState.startWorld.y, dragState.currentWorld.y);
				const right = Math.max(dragState.startWorld.x, dragState.currentWorld.x);
				const bottom = Math.max(dragState.startWorld.y, dragState.currentWorld.y);
				const matched = project.nodes
					.filter((node) => {
						const size = getNodeSize(node);
						const nodeRight = node.position.x + size.width;
						const nodeBottom = node.position.y + size.height;
						return (
							node.position.x <= right &&
							nodeRight >= left &&
							node.position.y <= bottom &&
							nodeBottom >= top
						);
					})
					.map((node) => node.id);
				setSelection(dragState.additive ? [...selectedNodeIds, ...matched] : matched);
			}
		}

		window.getSelection()?.removeAllRanges();
		dragState = null;
	}

	function handleCanvasWheel(event: WheelEvent) {
		event.preventDefault();
		const rect = canvasRef?.getBoundingClientRect();
		if (!rect) return;
		const localX = event.clientX - rect.left;
		const localY = event.clientY - rect.top;
		const before = screenToWorld(event.clientX, event.clientY);
		const delta = -event.deltaY * 0.0012;
		const nextZoom = clamp(project.viewport.zoom * (1 + delta), MIN_ZOOM, MAX_ZOOM);

		project.viewport.zoom = nextZoom;
		project.viewport.x = localX - before.x * nextZoom;
		project.viewport.y = localY - before.y * nextZoom;
		touchProject();
	}

	function handleKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		const isEditing =
			target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
		if (isEditing) return;

		if (event.key === 'Delete' || event.key === 'Backspace') {
			deleteSelectedNodes();
		}
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
			event.preventDefault();
			exportProject();
		}
	}

	function zoomBy(delta: number) {
		const nextZoom = clamp(project.viewport.zoom + delta, MIN_ZOOM, MAX_ZOOM);
		const centerBefore = {
			x: (canvasSize.width / 2 - project.viewport.x) / project.viewport.zoom,
			y: (canvasSize.height / 2 - project.viewport.y) / project.viewport.zoom
		};
		project.viewport.zoom = nextZoom;
		project.viewport.x = canvasSize.width / 2 - centerBefore.x * nextZoom;
		project.viewport.y = canvasSize.height / 2 - centerBefore.y * nextZoom;
		touchProject();
	}

	function resetViewport() {
		const bounds = getWorldBounds(project);
		const zoom = clamp(
			Math.min(canvasSize.width / (bounds.width + 260), canvasSize.height / (bounds.height + 260)),
			MIN_ZOOM,
			1.1
		);
		project.viewport.zoom = zoom;
		project.viewport.x = canvasSize.width / 2 - (bounds.x + bounds.width / 2) * zoom;
		project.viewport.y = canvasSize.height / 2 - (bounds.y + bounds.height / 2) * zoom;
		touchProject();
	}

	function getNextBranchPosition(anchorId: string | null) {
		const anchor = getNode(anchorId);
		if (!anchor) return { x: 0, y: 0 };
		const branchCount = getChildren(project, anchor.id, 'continue').length;
		const offset = (branchCount - 0.5) * NODE_GAP_Y;
		const anchorSize = getNodeSize(anchor);
		return {
			x: anchor.position.x + anchorSize.width + NODE_GAP_X,
			y: anchor.position.y + offset
		};
	}

	function createQuestionNode(anchorId: string | null, content: string, title = '新问题') {
		const position = anchorId ? getNextBranchPosition(anchorId) : { x: 0, y: 0 };
		const node = createNode({
			role: 'user',
			title,
			content: content.trim() || '写下你的问题...',
			position
		});
		project.nodes.push(node);
		if (anchorId) project.edges.push(createEdge('continue', anchorId, node.id));
		touchProject();
		setSelection([node.id]);
		return node;
	}

	function addBranchFromNode(nodeId: string) {
		const anchorId = findBranchAnchor(project, nodeId);
		const node = createQuestionNode(anchorId, '换一个角度继续追问...', '新分支');
		requestAnimationFrame(() => generateReply(node.id));
	}

	function addFollowUpFromAssistant(nodeId: string, content: string) {
		const node = createQuestionNode(nodeId, content, '继续追问');
		requestAnimationFrame(() => generateReply(node.id));
	}

	function addReplyPosition(userId: string) {
		const user = getNode(userId);
		if (!user) return { x: 0, y: 0 };
		const replyCount = getChildren(project, userId, 'reply').length;
		const userSize = getNodeSize(user);
		return {
			x: user.position.x + userSize.width + NODE_GAP_X,
			y: user.position.y + replyCount * 46
		};
	}

	function generateReply(userId: string) {
		const user = getNode(userId);
		if (!user || user.role !== 'user') return;

		const existingReply = getChildren(project, userId, 'reply')[0];
		if (existingReply) {
			retryReply(existingReply.id);
			return;
		}

		const reply = createNode({
			role: 'assistant',
			title: '生成中',
			content: '',
			position: addReplyPosition(userId)
		});
		project.nodes.push(reply);
		project.edges.push(createEdge('reply', userId, reply.id));
		touchProject();
		setSelection([reply.id]);
		void streamReply(userId, reply.id);
	}

	function retryReply(assistantId: string) {
		const userId = getUserForAssistant(project, assistantId);
		const assistant = getNode(assistantId);
		if (!userId || !assistant) return;
		assistant.title = '重新生成中';
		assistant.content = '';
		assistant.updatedAt = now();
		touchProject();
		void streamReply(userId, assistantId);
	}

	async function streamReply(userId: string, assistantId: string) {
		if (project.settings.ai.provider === 'openai-compatible') {
			await streamOpenAIReply(userId, assistantId);
			return;
		}

		streamMockReply(userId, assistantId);
	}

	function createAiRequest(userId: string, context: ContextPreview): AiReplyRequest | null {
		const user = getNode(userId);
		if (!user) return null;

		const nodeKind = (node: ForkMindNode): AiReplyRequest['nodes'][number]['kind'] => {
			if (node.id === user.id || context.pathNodes.some((pathNode) => pathNode.id === node.id)) {
				return 'path';
			}
			if (context.referenceNodes.some((referenceNode) => referenceNode.id === node.id)) {
				return 'reference';
			}
			if (context.pinnedNodes.some((pinnedNode) => pinnedNode.id === node.id)) {
				return 'pinned';
			}
			return 'context';
		};

		const nodes = context.nodes.map((node) => ({
			id: node.id,
			role: node.role,
			title: node.title,
			content: node.content,
			kind: nodeKind(node)
		}));
		const attachments = context.nodes.flatMap((node) =>
			node.attachments
				.filter((attachment) => attachment.kind === 'text' && attachment.extractedText)
				.map((attachment) => ({
					id: attachment.id,
					nodeId: node.id,
					nodeTitle: node.title,
					name: attachment.name,
					content: attachment.extractedText ?? ''
				}))
		);

		return {
			language: project.settings.language,
			baseURL:
				project.settings.ai.provider === 'openai-compatible' ? project.settings.ai.baseURL : undefined,
			apiKey: aiSecrets.openAICompatibleApiKey,
			model: project.settings.ai.provider === 'openai-compatible' ? project.settings.ai.model : undefined,
			temperature:
				project.settings.ai.provider === 'openai-compatible'
					? project.settings.ai.temperature
					: undefined,
			maxTokens:
				project.settings.ai.provider === 'openai-compatible' ? project.settings.ai.maxTokens : undefined,
			currentNode: {
				id: user.id,
				role: user.role,
				title: user.title,
				content: user.content,
				kind: 'path'
			},
			nodes,
			attachments
		};
	}

	async function streamOpenAIReply(userId: string, assistantId: string) {
		const assistant = getNode(assistantId);
		if (!assistant) return;
		const context = buildContextPreview(project, userId);
		const request = createAiRequest(userId, context);
		if (!request) return;

		aiStatus[assistantId] = 'generating';
		assistant.title = 'OpenAI 回复';
		assistant.content = '';
		assistant.updatedAt = now();
		touchProject();

		try {
			await streamOpenAICompatibleReply(request, fetch, (delta) => {
				const node = getNode(assistantId);
				if (!node) return;
				node.content += delta;
				node.updatedAt = now();
				touchProject();
			});
			delete aiStatus[assistantId];
			touchProject();
		} catch (error) {
			const node = getNode(assistantId);
			if (!node) return;
			aiStatus[assistantId] = 'failed';
			node.title = '生成失败';
			node.content =
				error instanceof Error ? error.message : 'OpenAI-compatible provider request failed.';
			node.updatedAt = now();
			touchProject();
		}
	}

	function streamMockReply(userId: string, assistantId: string) {
		const user = getNode(userId);
		const assistant = getNode(assistantId);
		if (!user || !assistant) return;
		aiStatus[assistantId] = 'generating';

		const context = buildContextPreview(project, userId);
		const shouldFail = /失败|fail|error/i.test(user.content);

		if (shouldFail) {
			window.setTimeout(() => {
				aiStatus[assistantId] = 'failed';
				assistant.title = '生成失败';
				assistant.content = 'Mock AI 遇到一次模拟失败。你可以点击“重试”验证错误恢复体验。';
				assistant.updatedAt = now();
				touchProject();
			}, 680);
			return;
		}

		const referenceLine =
			context.referenceNodes.length > 0
				? `引用节点：${context.referenceNodes.map((node) => node.title).join('、')}。`
				: '没有额外引用节点。';
		const attachmentLine =
			context.attachments.length > 0
				? `已读取上下文附件：${context.attachments.map((attachment) => attachment.name).join('、')}。`
				: '本次没有读取附件。';
		const response = [
			'这是基于当前分支路径生成的模拟回复。',
			`本次上下文包含 ${context.nodes.length} 个节点、${context.attachments.length} 个附件、${context.referenceNodes.length} 个引用节点。`,
			referenceLine,
			attachmentLine,
			'你可以从这个回复右侧继续展开，也可以回到上游节点创建兄弟分支来比较不同方案。'
		].join('\n\n');

		let index = 0;
		const step = () => {
			if (aiStatus[assistantId] !== 'generating') return;
			const node = getNode(assistantId);
			if (!node) return;

			index = Math.min(response.length, index + 5);
			node.title = 'Mock 回复';
			node.content = response.slice(0, index);
			node.updatedAt = now();
			touchProject();

			if (index < response.length) {
				window.setTimeout(step, 28);
			} else {
				delete aiStatus[assistantId];
				touchProject();
			}
		};

		window.setTimeout(step, 120);
	}

	function togglePinned(nodeId: string) {
		const node = getNode(nodeId);
		if (!node) return;
		node.contextOptions.pinned = !node.contextOptions.pinned;
		node.updatedAt = now();
		touchProject();
	}

	function toggleExcluded(nodeId: string) {
		const node = getNode(nodeId);
		if (!node) return;
		node.contextOptions.excluded = !node.contextOptions.excluded;
		node.updatedAt = now();
		touchProject();
	}

	function addReferenceFromSelection(nodeId: string) {
		const targetId = selectedNodeIds.find((id) => id !== nodeId);
		const node = getNode(nodeId);
		if (!node || !targetId || node.references.some((reference) => reference.nodeId === targetId)) return;

		node.references.push({
			nodeId: targetId,
			mode: 'context',
			includeAttachments: true
		});
		project.edges.push(createEdge('reference', nodeId, targetId));
		node.updatedAt = now();
		touchProject();
	}

	function removeReference(nodeId: string, referenceId: string) {
		const node = getNode(nodeId);
		if (!node) return;
		node.references = node.references.filter((reference) => reference.nodeId !== referenceId);
		project.edges = project.edges.filter(
			(edge) =>
				!(edge.type === 'reference' && edge.sourceNodeId === nodeId && edge.targetNodeId === referenceId)
		);
		node.updatedAt = now();
		touchProject();
	}

	function triggerAttachmentPicker(nodeId: string) {
		activeAttachmentNodeId = nodeId;
		attachmentInputRef?.click();
	}

	async function handleAttachmentFiles(event: Event) {
		const input = event.target as HTMLInputElement;
		const node = getNode(activeAttachmentNodeId);
		if (!node || !input.files) return;

		for (const file of Array.from(input.files)) {
			const attachment = await readAttachment(file);
			node.attachments.push(attachment);
		}

		node.updatedAt = now();
		touchProject();
		input.value = '';
		activeAttachmentNodeId = null;
	}

	function removeAttachment(nodeId: string, attachmentId: string) {
		const node = getNode(nodeId);
		if (!node) return;
		node.attachments = node.attachments.filter((attachment) => attachment.id !== attachmentId);
		node.updatedAt = now();
		touchProject();
	}

	async function copyNodeText(nodeId: string) {
		const node = getNode(nodeId);
		if (!node || !browser) return;
		const text = `${node.title}\n\n${node.content}`;
		await navigator.clipboard.writeText(text);
	}

	function deleteNode(nodeId: string) {
		deleteNodes([nodeId]);
	}

	function deleteSelectedNodes() {
		if (selectedNodeIds.length === 0) return;
		deleteNodes(selectedNodeIds);
	}

	function deleteNodes(nodeIds: string[]) {
		const selected = new Set(nodeIds.filter((nodeId) => !getNode(nodeId)?.locked));
		if (selected.size === 0) return;
		project.nodes = project.nodes.filter((node) => !selected.has(node.id));
		project.edges = project.edges.filter(
			(edge) => !selected.has(edge.sourceNodeId) && !selected.has(edge.targetNodeId)
		);
		for (const node of project.nodes) {
			node.references = node.references.filter((reference) => !selected.has(reference.nodeId));
		}
		selectedNodeIds = selectedNodeIds.filter((id) => !selected.has(id));
		lastSelectedNodeId = selectedNodeIds[selectedNodeIds.length - 1] ?? null;
		touchProject();
	}

	function resetProject() {
		project = createInitialProject();
		selectedNodeIds = [];
		lastSelectedNodeId = null;
		aiStatus = {};
		touchProject();
	}

	function exportProject() {
		if (!browser) return;
		const data = JSON.stringify(project, null, 2);
		const blob = new Blob([data], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = 'project.json';
		link.click();
		URL.revokeObjectURL(url);
	}

	function triggerImportPicker() {
		importInputRef?.click();
	}

	async function handleProjectImport(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			const text = await file.text();
			project = normalizeProject(JSON.parse(text));
			selectedNodeIds = [];
			lastSelectedNodeId = null;
			aiStatus = {};
		} catch {
			window.alert('导入失败：请选择 ForkMind 的 project.json 文件。');
		} finally {
			input.value = '';
		}
	}
</script>

<svelte:head>
	<title>ForkMind</title>
	<meta
		name="description"
		content="ForkMind is a local-first branching AI canvas for exploring ideas."
	/>
</svelte:head>

<div class="app-shell">
	<TopBar
		projectName={project.name}
		nodeCount={project.nodes.length}
		edgeCount={project.edges.length}
		aiSettings={project.settings.ai}
		apiKey={aiSecrets.openAICompatibleApiKey ?? ''}
		{availableModels}
		{modelDiscoveryState}
		{canvasMode}
		zoomPercent={Math.round(project.viewport.zoom * 100)}
		onProjectNameInput={updateProjectName}
		onAiProviderChange={updateAiProvider}
		onAiBaseURLInput={updateAiBaseURL}
		onAiApiKeyInput={updateAiApiKey}
		onAiModelInput={updateAiModel}
		onAiTemperatureInput={updateAiTemperature}
		onAiMaxTokensInput={updateAiMaxTokens}
		onDiscoverModels={discoverModels}
		onCanvasModeChange={(mode) => (canvasMode = mode)}
		onZoomBy={zoomBy}
		onResetViewport={resetViewport}
		onImport={triggerImportPicker}
		onExport={exportProject}
		onResetProject={resetProject}
	/>

	<main
		class="canvas"
		class:move-mode={canvasMode === 'move'}
		bind:this={canvasRef}
		onpointerdown={handleCanvasPointerDown}
		onwheel={handleCanvasWheel}
	>
		<div
			class="world"
			style={`width:${WORLD_SIZE}px;height:${WORLD_SIZE}px;transform:translate(${project.viewport.x}px, ${project.viewport.y}px) scale(${project.viewport.zoom});`}
		>
			<svg
				class="edges"
				width={WORLD_SIZE}
				height={WORLD_SIZE}
				viewBox={`${-WORLD_SIZE / 2} ${-WORLD_SIZE / 2} ${WORLD_SIZE} ${WORLD_SIZE}`}
				aria-hidden="true"
			>
				<defs>
					<marker
						id="arrow"
						markerWidth="10"
						markerHeight="10"
						refX="8"
						refY="3"
						orient="auto"
						markerUnits="strokeWidth"
					>
						<path d="M0,0 L0,6 L9,3 z" />
					</marker>
					<marker
						id="reference-arrow"
						markerWidth="10"
						markerHeight="10"
						refX="8"
						refY="3"
						orient="auto"
						markerUnits="strokeWidth"
					>
						<path d="M0,0 L0,6 L9,3 z" />
					</marker>
				</defs>
				{#each project.edges as edge (edge.id)}
					{@const path = edgePath(project, edge)}
					{#if path}
						<path
							class={edgeClass(edge)}
							d={path}
							marker-end={edge.type === 'reference' ? 'url(#reference-arrow)' : 'url(#arrow)'}
						/>
					{/if}
				{/each}
			</svg>

			{#if selectionBox}
				<div
					class="selection-box"
					style={`left:${selectionBox.left}px;top:${selectionBox.top}px;width:${selectionBox.width}px;height:${selectionBox.height}px;`}
				></div>
			{/if}

			{#each project.nodes as node (node.id)}
				<NodeCard
					{node}
					selected={selectedNodeIds.includes(node.id)}
					aiState={aiStatus[node.id]}
					{selectedNodeIds}
					referenceLookup={(nodeId) => getNode(nodeId) as ForkMindNode | null}
					onPointerDown={handleNodePointerDown}
					onTitleInput={updateNodeTitle}
					onContentInput={updateNodeContent}
					onAddBranch={addBranchFromNode}
					onFollowUp={addFollowUpFromAssistant}
					onGenerateReply={generateReply}
					onRetryReply={retryReply}
					onPickAttachment={triggerAttachmentPicker}
					onTogglePinned={togglePinned}
					onToggleExcluded={toggleExcluded}
					onAddReference={addReferenceFromSelection}
					onRemoveReference={removeReference}
					onRemoveAttachment={removeAttachment}
					onCopyText={copyNodeText}
					onDeleteNode={deleteNode}
				/>
			{/each}
		</div>

		<Minimap {minimap} />

		<input
			bind:this={attachmentInputRef}
			class="hidden-input"
			type="file"
			multiple
			accept=".txt,.md,.json,.csv,.log,.xml,.html,.css,.js,.ts,.svelte,text/*,application/json"
			onchange={handleAttachmentFiles}
		/>
		<input
			bind:this={importInputRef}
			class="hidden-input"
			type="file"
			accept="application/json,.json"
			onchange={handleProjectImport}
		/>
	</main>
</div>

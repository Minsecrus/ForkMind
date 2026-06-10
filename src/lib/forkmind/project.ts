import {
	DEFAULT_OPENAI_BASE_URL,
	DEFAULT_OPENAI_MODEL,
	NODE_HEIGHT,
	NODE_WIDTH,
	START_NODE_ID
} from './constants';
import type {
	Attachment,
	EdgeType,
	ForkMindEdge,
	ForkMindNode,
	ForkMindProject,
	NodeReference,
	NodeRole
} from './types';

export const now = () => new Date().toISOString();

export const uid = (prefix: string) =>
	`${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const DEFAULT_SYSTEM_INSTRUCTION = `# ForkMind System Instruction

你是一个运行在分支式思维画布中的 AI 协作者。你的目标不是把对话推进成单一路径，而是帮助用户把问题拆开、比较分支、保留上下文边界，并产出可以继续扩展的节点内容。

## 工作方式
- 优先回答当前用户节点的问题；把上游路径当作主线背景，把引用节点和固定节点当作补充背景。
- 尊重节点之间的边界：不要把其他分支里的结论当成当前分支已经确认的事实，除非它被明确引用或固定。
- 如果上下文不足，先给出最有用的下一步，不要为了完美信息停住；必要时用简短问题标出缺口。
- 对附件内容只使用已经提供的摘录；不要声称读取了未提供的文件内容。

## 输出风格
- 默认使用中文，除非当前节点明确要求其他语言。
- 回答要适合直接放进一个节点：结构清楚、信息密度高、少铺垫。
- 可以使用 Markdown，包括标题、列表、表格、代码块、KaTeX 公式和 Mermaid 图。
- 不要复述所有上下文；只引用对当前回答真正有用的部分。
- 区分事实、推断和建议；不确定时明确标注。

## 分支建议
- 当问题存在多种路线时，给出 2 到 4 个可并行探索的方向。
- 每个方向都要说明适用场景、代价或风险，而不是只列名字。
- 结尾可以给出一个最自然的下一问，帮助用户继续扩展画布。`;

export function createEdge(
	type: EdgeType,
	sourceNodeId: string,
	targetNodeId: string
): ForkMindEdge {
	return {
		id: uid('edge'),
		type,
		sourceNodeId,
		targetNodeId,
		createdAt: now()
	};
}

export function createNode(options: {
	id?: string;
	role: NodeRole;
	title: string;
	content: string;
	position: { x: number; y: number };
	pinned?: boolean;
	excluded?: boolean;
	references?: NodeReference[];
	attachments?: Attachment[];
	locked?: boolean;
}): ForkMindNode {
	const timestamp = now();
	return {
		id: options.id ?? uid('node'),
		role: options.role,
		locked: options.locked ?? false,
		title: options.title,
		content: options.content,
		position: options.position,
		size: {
			width: NODE_WIDTH,
			height: NODE_HEIGHT
		},
		attachments: options.attachments ?? [],
		references: options.references ?? [],
		contextOptions: {
			pinned: options.pinned ?? false,
			excluded: options.excluded ?? false,
			includeAttachments: true
		},
		createdAt: timestamp,
		updatedAt: timestamp
	};
}

export function createStartNode(position = { x: -160, y: -210 }): ForkMindNode {
	return createNode({
		id: START_NODE_ID,
		role: 'system',
		title: 'Start / System Instruction',
		content: DEFAULT_SYSTEM_INSTRUCTION,
		position,
		pinned: true,
		locked: true
	});
}

export function ensureStartNode(nodes: ForkMindNode[]) {
	const start = nodes.find((node) => node.id === START_NODE_ID);

	if (start) {
		start.role = 'system';
		start.locked = true;
		start.contextOptions.pinned = true;
		start.contextOptions.excluded = false;
		start.title = start.title || 'Start / System Instruction';
		return nodes;
	}

	return [createStartNode(), ...nodes];
}

export function createInitialProject(): ForkMindProject {
	const createdAt = now();
	const userId = uid('node');
	const assistantId = uid('node');
	const branchId = uid('node');
	const startNode = createStartNode();

	return {
		schemaVersion: 1,
		id: uid('project'),
		name: 'ForkMind 项目',
		createdAt,
		updatedAt: createdAt,
		viewport: {
			x: 180,
			y: 120,
			zoom: 0.92
		},
		settings: {
			language: 'zh-CN',
			mockAI: true,
			ai: {
				provider: 'mock'
			}
		},
		nodes: [
			startNode,
			createNode({
				id: userId,
				role: 'user',
				title: '起点问题',
				content: '我想把一次线性对话拆成几个可以并行比较的思路分支。',
				position: { x: 0, y: 80 }
			}),
			createNode({
				id: assistantId,
				role: 'assistant',
				title: 'Mock 回复',
				content:
					'这是基于当前分支路径生成的模拟回复。\n\n你可以从这里继续追问，也可以在同一个父级下开一个新分支，让不同思路彼此不污染。',
				position: { x: 420, y: 80 }
			}),
			createNode({
				id: branchId,
				role: 'user',
				title: '另一个分支',
				content: '如果我要先验证画布交互，第一版哪些能力最关键？',
				position: { x: 840, y: 260 },
				references: [{ nodeId: START_NODE_ID, mode: 'context', includeAttachments: true }]
			})
		],
		edges: [
			createEdge('reply', userId, assistantId),
			createEdge('continue', assistantId, branchId),
			createEdge('reference', branchId, START_NODE_ID)
		]
	};
}

export function normalizeProject(value: unknown): ForkMindProject {
	const fallback = createInitialProject();
	if (!value || typeof value !== 'object') return fallback;
	const candidate = value as Partial<ForkMindProject>;
	if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) return fallback;

	const nodes = ensureStartNode(candidate.nodes
		.filter((node): node is ForkMindNode => Boolean(node && node.id && node.role && node.position))
		.map((node) => ({
			...node,
			locked: node.id === START_NODE_ID || Boolean(node.locked),
			size: node.size ?? { width: NODE_WIDTH, height: NODE_HEIGHT },
			attachments: node.attachments ?? [],
			references: node.references ?? [],
			contextOptions: {
				pinned: Boolean(node.contextOptions?.pinned),
				excluded: Boolean(node.contextOptions?.excluded),
				includeAttachments: node.contextOptions?.includeAttachments !== false
			}
		})));

	return {
		schemaVersion: 1,
		id: candidate.id ?? uid('project'),
		name: candidate.name ?? 'ForkMind 项目',
		createdAt: candidate.createdAt ?? now(),
		updatedAt: candidate.updatedAt ?? now(),
		viewport: candidate.viewport ?? fallback.viewport,
		nodes,
		edges: candidate.edges.filter(
			(edge): edge is ForkMindEdge =>
				Boolean(edge && edge.id && edge.type && edge.sourceNodeId && edge.targetNodeId)
		),
		settings: {
			language: candidate.settings?.language ?? 'zh-CN',
			mockAI: candidate.settings?.mockAI ?? true,
			ai:
				candidate.settings?.ai?.provider === 'openai-compatible'
					? {
							provider: 'openai-compatible',
							baseURL: candidate.settings.ai.baseURL || DEFAULT_OPENAI_BASE_URL,
							model: candidate.settings.ai.model || DEFAULT_OPENAI_MODEL,
							temperature: candidate.settings.ai.temperature,
							maxTokens: candidate.settings.ai.maxTokens
						}
					: {
							provider: 'mock'
						}
		}
	};
}

export async function readAttachment(file: File): Promise<Attachment> {
	const timestamp = now();
	const readable =
		file.type.startsWith('text/') ||
		/\.(txt|md|json|csv|log|xml|html|css|js|ts|svelte)$/i.test(file.name);

	if (!readable) {
		return {
			id: uid('attachment'),
			name: file.name,
			mime: file.type || 'application/octet-stream',
			size: file.size,
			kind: 'unsupported',
			createdAt: timestamp
		};
	}

	return {
		id: uid('attachment'),
		name: file.name,
		mime: file.type || 'text/plain',
		size: file.size,
		kind: 'text',
		extractedText: await file.text(),
		createdAt: timestamp
	};
}

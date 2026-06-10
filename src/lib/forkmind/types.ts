export type NodeRole = 'user' | 'assistant' | 'system';
export type EdgeType = 'continue' | 'reply' | 'reference';
export type CanvasMode = 'select' | 'move';
export type AttachmentKind = 'text' | 'unsupported';
export type AiState = 'generating' | 'failed';
export type AiProviderKind = 'mock' | 'openai-compatible';

export type Point = {
	x: number;
	y: number;
};

export type Size = {
	width: number;
	height: number;
};

export type Attachment = {
	id: string;
	name: string;
	mime: string;
	size: number;
	kind: AttachmentKind;
	extractedText?: string;
	createdAt: string;
};

export type NodeReference = {
	nodeId: string;
	mode: 'context';
	includeAttachments?: boolean;
};

export type ForkMindNode = {
	id: string;
	role: NodeRole;
	locked?: boolean;
	title: string;
	content: string;
	position: Point;
	size?: Size;
	attachments: Attachment[];
	references: NodeReference[];
	contextOptions: {
		pinned?: boolean;
		excluded?: boolean;
		includeAttachments?: boolean;
	};
	createdAt: string;
	updatedAt: string;
};

export type ForkMindEdge = {
	id: string;
	type: EdgeType;
	sourceNodeId: string;
	targetNodeId: string;
	createdAt: string;
};

export type ForkMindProject = {
	schemaVersion: 1;
	id: string;
	name: string;
	createdAt: string;
	updatedAt: string;
	viewport: {
		x: number;
		y: number;
		zoom: number;
	};
	nodes: ForkMindNode[];
	edges: ForkMindEdge[];
	settings: {
		language: 'zh-CN' | 'en-US';
		mockAI: boolean;
		ai: AiProviderSettings;
	};
};

export type AiProviderSettings =
	| {
			provider: 'mock';
	  }
	| {
			provider: 'openai-compatible';
			baseURL: string;
			model: string;
			temperature?: number;
			maxTokens?: number;
	  };

export type AiSecrets = {
	openAICompatibleApiKey?: string;
};

export type AiContextNode = {
	id: string;
	role: NodeRole;
	title: string;
	content: string;
	kind: 'path' | 'reference' | 'pinned' | 'context';
};

export type AiContextAttachment = {
	id: string;
	nodeId: string;
	nodeTitle: string;
	name: string;
	content: string;
};

export type AiReplyRequest = {
	language: ForkMindProject['settings']['language'];
	baseURL?: string;
	apiKey?: string;
	model?: string;
	temperature?: number;
	maxTokens?: number;
	currentNode: AiContextNode;
	nodes: AiContextNode[];
	attachments: AiContextAttachment[];
};

export type ContextPreview = {
	nodes: ForkMindNode[];
	pathNodes: ForkMindNode[];
	referenceNodes: ForkMindNode[];
	pinnedNodes: ForkMindNode[];
	attachments: Attachment[];
};

export type SelectionBox = {
	left: number;
	top: number;
	width: number;
	height: number;
};

export type MinimapNode = {
	id: string;
	role: NodeRole;
	selected: boolean;
	x: number;
	y: number;
	width: number;
	height: number;
};

export type MinimapModel = {
	nodes: MinimapNode[];
	view: {
		x: number;
		y: number;
		width: number;
		height: number;
	};
};

export type DragState =
	| {
			type: 'node';
			pointerId: number;
			startClient: Point;
			startWorld: Point;
			nodeIds: string[];
			startPositions: Record<string, Point>;
			moved: boolean;
	  }
	| {
			type: 'pan';
			pointerId: number;
			startClient: Point;
			startViewport: Point;
			moved: boolean;
	  }
	| {
			type: 'box';
			pointerId: number;
			additive: boolean;
			startWorld: Point;
			currentWorld: Point;
			moved: boolean;
	  };

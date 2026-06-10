import {
	MAP_HEIGHT,
	MAP_PADDING,
	MAP_WIDTH,
	NODE_HEIGHT,
	NODE_MAX_AUTO_WIDTH,
	NODE_WIDTH
} from './constants';
import type {
	Attachment,
	ContextPreview,
	EdgeType,
	ForkMindEdge,
	ForkMindNode,
	ForkMindProject,
	MinimapModel,
	Size
} from './types';

export function getNodeSize(node: ForkMindNode): Size {
	const explicitSize = node.size ?? { width: NODE_WIDTH, height: NODE_HEIGHT };
	const contentWidth = getContentSuggestedWidth(node);
	return {
		width: Math.max(explicitSize.width, contentWidth),
		height: explicitSize.height
	};
}

function getContentSuggestedWidth(node: ForkMindNode) {
	const text = `${node.title}\n${node.content}`;
	const length = text.trim().length;
	const lines = text.split(/\r?\n/).map((line) => Array.from(line.trim()).length);
	const longestLine = Math.max(0, ...lines);
	const paragraphLikeLines = lines.filter((line) => line >= 24).length;
	const lengthWidth = NODE_WIDTH + Math.max(0, length - 120) * 0.72;
	const lineWidth = NODE_WIDTH + Math.max(0, longestLine - 30) * 8.5;
	const paragraphWidth = NODE_WIDTH + Math.max(0, paragraphLikeLines - 1) * 56;
	const suggested = Math.max(lengthWidth, lineWidth, paragraphWidth);

	return clamp(Math.round(suggested), NODE_WIDTH, NODE_MAX_AUTO_WIDTH);
}

export function roleLabel(role: ForkMindNode['role']) {
	if (role === 'assistant') return 'AI';
	if (role === 'system') return '背景';
	return '用户';
}

export function nodeSummary(node: ForkMindNode) {
	const firstLine = node.content.split('\n').find(Boolean);
	return firstLine ?? node.title;
}

export function formatBytes(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

export function getNode(project: ForkMindProject, nodeId: string | null | undefined) {
	if (!nodeId) return null;
	return project.nodes.find((node) => node.id === nodeId) ?? null;
}

export function getChildren(project: ForkMindProject, nodeId: string, type?: EdgeType) {
	return project.edges
		.filter((edge) => edge.sourceNodeId === nodeId && (!type || edge.type === type))
		.map((edge) => getNode(project, edge.targetNodeId))
		.filter((node): node is ForkMindNode => Boolean(node));
}

export function getParents(project: ForkMindProject, nodeId: string, type?: EdgeType) {
	return project.edges
		.filter((edge) => edge.targetNodeId === nodeId && (!type || edge.type === type))
		.map((edge) => getNode(project, edge.sourceNodeId))
		.filter((node): node is ForkMindNode => Boolean(node));
}

export function getUserForAssistant(project: ForkMindProject, assistantId: string) {
	const parent = getParents(project, assistantId, 'reply')[0];
	return parent?.id ?? null;
}

export function findContinueParent(project: ForkMindProject, nodeId: string) {
	const node = getNode(project, nodeId);
	if (!node) return null;
	if (node.role === 'assistant' || node.role === 'system') return node.id;
	const continueParent = getParents(project, nodeId, 'continue')[0];
	return continueParent?.id ?? null;
}

export function findBranchAnchor(project: ForkMindProject, nodeId: string | null) {
	if (!nodeId) {
		const assistant = project.nodes.find((node) => node.role === 'assistant');
		return assistant?.id ?? project.nodes[0]?.id ?? null;
	}

	const node = getNode(project, nodeId);
	if (!node) return project.nodes[0]?.id ?? null;
	if (node.role === 'user') return findContinueParent(project, node.id);
	return node.id;
}

export function findPath(project: ForkMindProject, startId: string, endId: string) {
	const queue = [startId];
	const previous = new Map<string, string | null>([[startId, null]]);

	while (queue.length > 0) {
		const current = queue.shift();
		if (!current) break;
		if (current === endId) break;

		const neighbors = project.edges
			.filter((edge) => edge.sourceNodeId === current || edge.targetNodeId === current)
			.flatMap((edge) => (edge.sourceNodeId === current ? [edge.targetNodeId] : [edge.sourceNodeId]));

		for (const neighbor of neighbors) {
			if (previous.has(neighbor)) continue;
			previous.set(neighbor, current);
			queue.push(neighbor);
		}
	}

	if (!previous.has(endId)) return [];
	const path: string[] = [];
	let cursor: string | null = endId;
	while (cursor) {
		path.unshift(cursor);
		cursor = previous.get(cursor) ?? null;
	}
	return path;
}

export function collectPathToRoot(project: ForkMindProject, nodeId: string) {
	const result: ForkMindNode[] = [];
	const visited = new Set<string>();
	let cursor: ForkMindNode | null = getNode(project, nodeId);

	while (cursor && !visited.has(cursor.id)) {
		visited.add(cursor.id);
		result.unshift(cursor);
		const parentEdge = project.edges.find(
			(edge) =>
				edge.targetNodeId === cursor?.id && (edge.type === 'continue' || edge.type === 'reply')
		);
		cursor = parentEdge ? getNode(project, parentEdge.sourceNodeId) : null;
	}

	return result;
}

export function buildContextPreview(project: ForkMindProject, userId: string): ContextPreview {
	const userNode = getNode(project, userId);
	if (!userNode) {
		return { nodes: [], pathNodes: [], referenceNodes: [], pinnedNodes: [], attachments: [] };
	}

	const pathNodes = collectPathToRoot(project, userId);
	const referenceNodes = userNode.references
		.map((reference) => getNode(project, reference.nodeId))
		.filter((node): node is ForkMindNode => Boolean(node));
	const pinnedNodes = project.nodes.filter((node) => node.contextOptions.pinned);

	const byId = new Map<string, ForkMindNode>();
	for (const node of [...pathNodes, ...referenceNodes, ...pinnedNodes]) {
		if (!node.contextOptions.excluded) byId.set(node.id, node);
	}

	const nodes = [...byId.values()];
	const referenceIds = new Set(referenceNodes.map((node) => node.id));
	const attachments = nodes.flatMap((node) => {
		const reference = userNode.references.find((item) => item.nodeId === node.id);
		const includeAttachments =
			node.contextOptions.includeAttachments !== false &&
			(!referenceIds.has(node.id) || reference?.includeAttachments !== false);
		if (!includeAttachments || node.contextOptions.excluded) return [];
		return node.attachments.filter((attachment: Attachment) => attachment.kind === 'text');
	});

	return {
		nodes,
		pathNodes,
		referenceNodes: referenceNodes.filter((node) => !node.contextOptions.excluded),
		pinnedNodes: pinnedNodes.filter((node) => !node.contextOptions.excluded),
		attachments
	};
}

export function getWorldBounds(project: ForkMindProject) {
	if (project.nodes.length === 0) {
		return { x: -400, y: -300, width: 800, height: 600 };
	}

	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;

	for (const node of project.nodes) {
		const size = getNodeSize(node);
		minX = Math.min(minX, node.position.x);
		minY = Math.min(minY, node.position.y);
		maxX = Math.max(maxX, node.position.x + size.width);
		maxY = Math.max(maxY, node.position.y + size.height);
	}

	return {
		x: minX,
		y: minY,
		width: maxX - minX,
		height: maxY - minY
	};
}

export function buildMinimapModel(
	project: ForkMindProject,
	canvasSize: Size,
	selectedNodeIds: string[]
): MinimapModel {
	const bounds = getWorldBounds(project);
	const padded = {
		x: bounds.x - 160,
		y: bounds.y - 140,
		width: bounds.width + 320,
		height: bounds.height + 280
	};
	const scale = Math.min(
		(MAP_WIDTH - MAP_PADDING * 2) / padded.width,
		(MAP_HEIGHT - MAP_PADDING * 2) / padded.height
	);
	const offsetX = MAP_PADDING + (MAP_WIDTH - MAP_PADDING * 2 - padded.width * scale) / 2;
	const offsetY = MAP_PADDING + (MAP_HEIGHT - MAP_PADDING * 2 - padded.height * scale) / 2;

	const toMap = (point: { x: number; y: number }) => ({
		x: offsetX + (point.x - padded.x) * scale,
		y: offsetY + (point.y - padded.y) * scale
	});

	const viewTopLeft = {
		x: -project.viewport.x / project.viewport.zoom,
		y: -project.viewport.y / project.viewport.zoom
	};
	const view = {
		x: viewTopLeft.x,
		y: viewTopLeft.y,
		width: canvasSize.width / project.viewport.zoom,
		height: canvasSize.height / project.viewport.zoom
	};
	const viewMap = toMap(view);

	return {
		nodes: project.nodes.map((node) => {
			const size = getNodeSize(node);
			const point = toMap(node.position);
			return {
				id: node.id,
				role: node.role,
				selected: selectedNodeIds.includes(node.id),
				x: point.x,
				y: point.y,
				width: Math.max(4, size.width * scale),
				height: Math.max(3, size.height * scale)
			};
		}),
		view: {
			x: viewMap.x,
			y: viewMap.y,
			width: Math.max(12, view.width * scale),
			height: Math.max(10, view.height * scale)
		}
	};
}

export function edgePath(project: ForkMindProject, edge: ForkMindEdge) {
	const source = getNode(project, edge.sourceNodeId);
	const target = getNode(project, edge.targetNodeId);
	if (!source || !target) return '';
	const sourceSize = getNodeSize(source);
	const targetSize = getNodeSize(target);

	const start =
		edge.type === 'reference'
			? {
					x: source.position.x + sourceSize.width / 2,
					y: source.position.y + sourceSize.height / 2
				}
			: {
					x: source.position.x + sourceSize.width,
					y: source.position.y + sourceSize.height / 2
				};
	const end =
		edge.type === 'reference'
			? {
					x: target.position.x + targetSize.width / 2,
					y: target.position.y + targetSize.height / 2
				}
			: {
					x: target.position.x,
					y: target.position.y + targetSize.height / 2
				};
	const dx = Math.max(90, Math.abs(end.x - start.x) * 0.45);
	return `M ${start.x} ${start.y} C ${start.x + dx} ${start.y}, ${end.x - dx} ${end.y}, ${end.x} ${end.y}`;
}

export function edgeClass(edge: ForkMindEdge) {
	return `edge edge-${edge.type}`;
}

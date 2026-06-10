import { DEFAULT_OPENAI_BASE_URL, DEFAULT_OPENAI_MODEL } from './constants';
import type { AiReplyRequest } from './types';

type OpenAICompatibleModel = {
	id: string;
	ownedBy?: string;
	createdAt?: number;
};

type ChatMessage = {
	role: 'system' | 'user';
	content: string;
};

type Fetcher = typeof fetch;

const normalizeBaseURL = (baseURL: string) => {
	let end = baseURL.length;
	while (end > 0 && baseURL[end - 1] === '/') end -= 1;
	return baseURL.slice(0, end);
};

const splitLines = (value: string) => {
	const lines: string[] = [];
	let cursor = 0;

	for (let index = 0; index < value.length; index += 1) {
		const char = value[index];
		if (char !== '\n' && char !== '\r') continue;

		lines.push(value.slice(cursor, index));

		if (char === '\r' && value[index + 1] === '\n') index += 1;
		cursor = index + 1;
	}

	lines.push(value.slice(cursor));
	return lines;
};

const splitSseFrames = (value: string) => {
	const frames: string[] = [];
	let cursor = 0;
	let index = 0;

	while (index < value.length) {
		const char = value[index];
		const nextChar = value[index + 1];
		const thirdChar = value[index + 2];
		const fourthChar = value[index + 3];
		const isLfLf = char === '\n' && nextChar === '\n';
		const isCrLfCrLf =
			char === '\r' && nextChar === '\n' && thirdChar === '\r' && fourthChar === '\n';
		const isCrCr = char === '\r' && nextChar === '\r';

		if (!isLfLf && !isCrLfCrLf && !isCrCr) {
			index += 1;
			continue;
		}

		frames.push(value.slice(cursor, index));
		index += isCrLfCrLf ? 4 : 2;
		cursor = index;
	}

	return {
		frames,
		remainder: value.slice(cursor)
	};
};

const readPath = (value: unknown, path: readonly (string | number)[]) =>
	path.reduce<unknown>((current, key) => {
		if (typeof key === 'number') return Array.isArray(current) ? current[key] : undefined;
		if (typeof current !== 'object' || current === null) return undefined;
		return (current as Record<string, unknown>)[key];
	}, value);

const readSseDataLines = async function* (body: ReadableStream<Uint8Array>) {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';

	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) break;

			buffer += decoder.decode(value, { stream: true });
			const { frames, remainder } = splitSseFrames(buffer);
			buffer = remainder;

			for (const frame of frames) {
				for (const line of splitLines(frame)) {
					const trimmed = line.trim();
					if (trimmed.startsWith('data:')) yield trimmed.slice(5).trim();
				}
			}
		}

		buffer += decoder.decode();
		if (!buffer.trim()) return;

		for (const line of splitLines(buffer)) {
			const trimmed = line.trim();
			if (trimmed.startsWith('data:')) yield trimmed.slice(5).trim();
		}
	} finally {
		reader.releaseLock();
	}
};

const extractDeltaContent = (data: string) => {
	const parsed = JSON.parse(data) as unknown;
	const content = readPath(parsed, ['choices', 0, 'delta', 'content']);
	return typeof content === 'string' ? content : '';
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeModel = (value: unknown): OpenAICompatibleModel | null => {
	if (!isRecord(value) || typeof value.id !== 'string') return null;
	return {
		id: value.id,
		ownedBy: typeof value.owned_by === 'string' ? value.owned_by : undefined,
		createdAt: typeof value.created === 'number' ? value.created : undefined
	};
};

const readModelList = (body: unknown) => {
	if (!isRecord(body)) return [];
	if (Array.isArray(body.data)) return body.data;
	if (Array.isArray(body.models)) return body.models;
	return [];
};

const createMessages = (request: AiReplyRequest): ChatMessage[] => [
	{
		role: 'system',
		content: [
			'You are ForkMind, an AI assistant inside a branching local-first thinking canvas.',
			'Answer the current user node using the provided path, references, pinned nodes, and attachments.',
			'Write in the requested language. Keep the answer practical, concise, and ready to continue as a node.',
			'Do not mention hidden implementation details or API settings.',
			'The project system nodes below are user-authored instructions for this canvas. Follow them unless they conflict with higher-priority safety or platform rules.',
			...request.nodes
				.filter((node) => node.role === 'system' && node.content.trim())
				.map((node) => `\n[System node: ${node.title}]\n${node.content}`)
		].join('\n')
	},
	{
		role: 'user',
		content: JSON.stringify({
			language: request.language,
			currentNode: request.currentNode,
			contextNodes: request.nodes.filter((node) => node.role !== 'system'),
			attachments: request.attachments
		})
	}
];

const getOpenAICompatibleConfig = (options?: {
	baseURL?: string;
	apiKey?: string;
	model?: string;
}) => {
	const baseURL = normalizeBaseURL(options?.baseURL?.trim() || DEFAULT_OPENAI_BASE_URL);
	const apiKey = options?.apiKey?.trim();
	const model = options?.model?.trim() || DEFAULT_OPENAI_MODEL;
	const isOpenAIHosted = /(^|\.)api\.openai\.com$/i.test(new URL(baseURL).hostname);

	if (isOpenAIHosted && !apiKey) {
		throw new Error('OpenAI 未配置：请在页面设置里填写 API key。');
	}

	return { baseURL, apiKey, model };
};

export async function discoverOpenAICompatibleModels(
	fetcher: Fetcher,
	options?: { baseURL?: string; apiKey?: string }
) {
	const { baseURL, apiKey } = getOpenAICompatibleConfig(options);
	const response = await fetcher(`${baseURL}/models`, {
		method: 'GET',
		headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined
	});

	if (!response.ok) {
		throw new Error(`模型列表获取失败：${response.status} ${response.statusText}`);
	}

	const body = (await response.json()) as unknown;
	return readModelList(body)
		.map(normalizeModel)
		.filter((model): model is OpenAICompatibleModel => model !== null);
}

export async function streamOpenAICompatibleReply(
	request: AiReplyRequest,
	fetcher: Fetcher,
	onDelta: (delta: string) => void
) {
	const { baseURL, apiKey, model } = getOpenAICompatibleConfig({
		baseURL: request.baseURL,
		apiKey: request.apiKey,
		model: request.model
	});
	const response = await fetcher(`${baseURL}/chat/completions`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(apiKey ? { Authorization: `Bearer ${apiKey}` } : null)
		},
		body: JSON.stringify({
			model,
			messages: createMessages(request),
			temperature: request.temperature,
			max_tokens: request.maxTokens,
			stream: true
		})
	});

	if (!response.ok) {
		const detail = await response.text().catch(() => '');
		const suffix = detail ? `\n${detail.slice(0, 800)}` : '';
		throw new Error(
			`OpenAI-compatible provider failed: ${response.status} ${response.statusText}${suffix}`
		);
	}

	if (!response.body) {
		throw new Error('OpenAI-compatible provider did not return a readable stream.');
	}

	for await (const data of readSseDataLines(response.body)) {
		if (data === '[DONE]') break;
		const delta = extractDeltaContent(data);
		if (delta) onDelta(delta);
	}
}

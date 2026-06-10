<script lang="ts">
	import { tick } from 'svelte';
	import {
		AlertTriangle,
		Ban,
		Bot,
		Brain,
		ChevronsDown,
		ChevronsUp,
		Code2,
		Copy,
		Eye,
		FileText,
		FileUp,
		Link2,
		LoaderCircle,
		Paperclip,
		Pin,
		PinOff,
		RefreshCcw,
		SendHorizontal,
		Trash2,
		User
	} from '@lucide/svelte';
	import MarkdownView from './MarkdownView.svelte';
	import { START_NODE_ID } from '$lib/forkmind/constants';
	import { formatBytes, getNodeSize, roleLabel } from '$lib/forkmind/graph';
	import type { AiState, ForkMindNode } from '$lib/forkmind/types';

	type Props = {
		node: ForkMindNode;
		selected: boolean;
		aiState?: AiState;
		selectedNodeIds: string[];
		referenceLookup: (nodeId: string) => ForkMindNode | null;
		onPointerDown: (event: PointerEvent, nodeId: string) => void;
		onContextMenu: (event: MouseEvent, nodeId: string) => void;
		onTitleInput: (nodeId: string, value: string) => void;
		onContentInput: (nodeId: string, value: string) => void;
		onFollowUp: (nodeId: string, content: string) => void;
		onRetryReply: (nodeId: string) => void;
		onPickAttachment: (nodeId: string) => void;
		onTogglePinned: (nodeId: string) => void;
		onToggleExcluded: (nodeId: string) => void;
		onAddReference: (nodeId: string) => void;
		onRemoveReference: (nodeId: string, referenceId: string) => void;
		onRemoveAttachment: (nodeId: string, attachmentId: string) => void;
		onCopyText: (nodeId: string) => void;
		onDeleteNode: (nodeId: string) => void;
	};

	let {
		node,
		selected,
		aiState,
		selectedNodeIds,
		referenceLookup,
		onPointerDown,
		onContextMenu,
		onTitleInput,
		onContentInput,
		onFollowUp,
		onRetryReply,
		onPickAttachment,
		onTogglePinned,
		onToggleExcluded,
		onAddReference,
		onRemoveReference,
		onRemoveAttachment,
		onCopyText,
		onDeleteNode
	}: Props = $props();

	let size = $derived(getNodeSize(node));
	let canReference = $derived(selectedNodeIds.filter((id) => id !== node.id).length > 0);
	let isLocked = $derived(Boolean(node.locked));
	let isStart = $derived(node.id === START_NODE_ID);
	let canFollowUp = $derived(node.role === 'assistant' || isStart);
	let followUpPlaceholder = $derived(isStart ? '从 Start 开始提问...' : '继续追问...');
	let hasLongContent = $derived.by(() => {
		const content = node.content.trim();
		if (!content) return false;

		const lines = content.split(/\r?\n/);
		const longestLine = Math.max(0, ...lines.map((line) => Array.from(line.trim()).length));
		return content.length > 520 || lines.length > 10 || longestLine > 120;
	});
	let followUpDraft = $state('');
	let contentMode = $state<'preview' | 'raw'>('preview');
	let userContentEditing = $state(false);
	let contentTextareaRef = $state<HTMLTextAreaElement | null>(null);
	let contentExpanded = $state(true);
	let showContentMode = $derived(node.role !== 'user');
	let editingContent = $derived(
		contentMode === 'raw' || (node.role === 'user' && userContentEditing)
	);
	let contentCollapsed = $derived(hasLongContent && !contentExpanded);

	function stopInteractivePointer(event: PointerEvent) {
		event.stopPropagation();
	}

	function autosize(textarea: HTMLTextAreaElement) {
		const sync = () => {
			textarea.style.height = 'auto';
			textarea.style.height = `${textarea.scrollHeight}px`;
		};

		sync();
		textarea.addEventListener('input', sync);

		return {
			update: sync,
			destroy() {
				textarea.removeEventListener('input', sync);
			}
		};
	}

	function submitFollowUp() {
		const content = followUpDraft.trim();
		if (!content) return;
		onFollowUp(node.id, content);
		followUpDraft = '';
	}

	async function startContentEdit() {
		if (node.role !== 'user') return;
		userContentEditing = true;
		contentExpanded = true;
		await tick();
		contentTextareaRef?.focus();
	}
</script>

<section
	class={`node-card ${node.role}`}
	class:selected
	class:excluded={node.contextOptions.excluded}
	role="group"
	aria-label={`${roleLabel(node.role)}节点：${node.title}`}
	data-node-id={node.id}
	data-node-role={node.role}
	style={`left:${node.position.x}px;top:${node.position.y}px;width:${size.width}px;`}
	onpointerdown={(event) => onPointerDown(event, node.id)}
	oncontextmenu={(event) => onContextMenu(event, node.id)}
>
	<div class="node-head">
		<div class="role-icon" title={roleLabel(node.role)}>
			{#if node.role === 'assistant'}
				<Bot size={16} />
			{:else if node.role === 'system'}
				<Brain size={16} />
			{:else}
				<User size={16} />
			{/if}
		</div>

		<input
			class="node-title"
			aria-label="节点标题"
			value={node.title}
			onpointerdown={stopInteractivePointer}
			oninput={(event) => onTitleInput(node.id, event.currentTarget.value)}
		/>

		{#if showContentMode}
			<button
				type="button"
				class="mode-toggle"
				title={contentMode === 'preview' ? '切换到 Raw' : '切换到 Preview'}
				aria-label={contentMode === 'preview' ? '切换到 Raw' : '切换到 Preview'}
				onpointerdown={stopInteractivePointer}
				onclick={() => (contentMode = contentMode === 'preview' ? 'raw' : 'preview')}
			>
				{#if contentMode === 'preview'}
					<Code2 size={15} />
				{:else}
					<Eye size={15} />
				{/if}
			</button>
		{/if}

		<div class="node-badges">
			{#if aiState === 'generating'}
				<span title="生成中"><LoaderCircle class="spin" size={15} /></span>
			{/if}
			{#if aiState === 'failed'}
				<span class="danger-badge" title="生成失败"><AlertTriangle size={15} /></span>
			{/if}
			{#if node.contextOptions.pinned}
				<span title="固定到上下文"><Pin size={14} /></span>
			{/if}
			{#if isLocked}
				<span title="Start 节点不可删除"><Brain size={14} /></span>
			{/if}
			{#if node.contextOptions.excluded}
				<span title="排除上下文"><Ban size={14} /></span>
			{/if}
			{#if node.references.length > 0}
				<span title={`${node.references.length} 个引用`}><Link2 size={14} /></span>
			{/if}
			{#if node.attachments.length > 0}
				<span title={`${node.attachments.length} 个附件`}><Paperclip size={14} /></span>
			{/if}
		</div>
	</div>

	{#if editingContent}
		<textarea
			bind:this={contentTextareaRef}
			class="node-content raw-content"
			class:collapsed={contentCollapsed}
			aria-label="节点内容"
			value={node.content}
			onpointerdown={stopInteractivePointer}
			oninput={(event) => onContentInput(node.id, event.currentTarget.value)}
			onblur={() => {
				if (node.role === 'user') userContentEditing = false;
			}}
			use:autosize
			placeholder="写下这个节点的内容"
		></textarea>
	{:else}
		<div
			class="node-content preview-content"
			class:editable-preview={node.role === 'user'}
			class:collapsed={contentCollapsed}
			role="textbox"
			aria-readonly={node.role === 'user' ? 'false' : 'true'}
			tabindex="0"
			onpointerdown={(event) => {
				stopInteractivePointer(event);
				if (node.role === 'user') event.preventDefault();
			}}
			onclick={(event) => {
				event.stopPropagation();
				void startContentEdit();
			}}
			onkeydown={(event) => {
				if (node.role !== 'user' || (event.key !== 'Enter' && event.key !== ' ')) return;
				event.preventDefault();
				void startContentEdit();
			}}
		>
			{#if node.content.trim()}
				<MarkdownView content={node.content} nodeId={node.id} />
			{:else}
				<span class="empty-content">写下这个节点的内容</span>
			{/if}
		</div>
	{/if}

	{#if node.attachments.length > 0}
		<div class="attachment-list">
			{#each node.attachments as attachment (attachment.id)}
				<div class:unsupported={attachment.kind === 'unsupported'} class="attachment-pill">
					<FileText size={13} />
					<span>{attachment.name}</span>
					<small>{attachment.kind === 'text' ? formatBytes(attachment.size) : '暂不读取'}</small>
					<button
						type="button"
						title="移除附件"
						onclick={() => onRemoveAttachment(node.id, attachment.id)}
					>
						<Trash2 size={12} />
					</button>
				</div>
			{/each}
		</div>
	{/if}

	{#if node.references.length > 0}
		<div class="reference-list">
			{#each node.references as reference (reference.nodeId)}
				{@const referenceNode = referenceLookup(reference.nodeId)}
				{#if referenceNode}
					<button
						type="button"
						title="移除引用"
						onclick={() => onRemoveReference(node.id, reference.nodeId)}
					>
						<Link2 size={12} />
						<span>{referenceNode.title}</span>
					</button>
				{/if}
			{/each}
		</div>
	{/if}

	<div class="node-actions">
		{#if hasLongContent}
			<button
				type="button"
				title={contentExpanded ? '折叠内容' : '展开内容'}
				onclick={() => (contentExpanded = !contentExpanded)}
			>
				{#if contentExpanded}
					<ChevronsUp size={16} />
				{:else}
					<ChevronsDown size={16} />
				{/if}
			</button>
		{/if}
		<button type="button" title="复制文字" onclick={() => onCopyText(node.id)}>
			<Copy size={16} />
		</button>
		<button type="button" title="挂载文件" onclick={() => onPickAttachment(node.id)}>
			<FileUp size={16} />
		</button>
		<button
			type="button"
			title={node.contextOptions.pinned ? '取消固定' : '固定到上下文'}
			class:active={node.contextOptions.pinned}
			disabled={isLocked}
			onclick={() => onTogglePinned(node.id)}
		>
			{#if node.contextOptions.pinned}
				<PinOff size={16} />
			{:else}
				<Pin size={16} />
			{/if}
		</button>
		<button
			type="button"
			title={node.contextOptions.excluded ? '重新进入上下文' : '排除上下文'}
			class:active={node.contextOptions.excluded}
			disabled={isLocked}
			onclick={() => onToggleExcluded(node.id)}
		>
			<Ban size={16} />
		</button>
		<button
			type="button"
			title="引用当前多选中的另一个节点"
			disabled={!canReference}
			onclick={() => onAddReference(node.id)}
		>
			<Link2 size={16} />
		</button>
		{#if node.role === 'assistant'}
			<button type="button" title="重试" onclick={() => onRetryReply(node.id)}>
				<RefreshCcw size={16} />
			</button>
		{/if}
		{#if !isLocked}
			<button
				type="button"
				class="danger-action"
				title="删除节点"
				onclick={() => onDeleteNode(node.id)}
			>
				<Trash2 size={16} />
			</button>
		{/if}
	</div>

	{#if canFollowUp}
		<div class="follow-up-box">
			<textarea
				aria-label={isStart ? '从 Start 开始提问' : '继续追问'}
				bind:value={followUpDraft}
				use:autosize
				placeholder={followUpPlaceholder}
				onpointerdown={stopInteractivePointer}
				onkeydown={(event) => {
					if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') submitFollowUp();
				}}
			></textarea>
			<button
				type="button"
				title="发送追问"
				onpointerdown={stopInteractivePointer}
				onclick={submitFollowUp}
				disabled={!followUpDraft.trim()}
			>
				<SendHorizontal size={16} />
			</button>
		</div>
	{/if}
</section>

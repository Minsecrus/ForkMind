<script lang="ts">
	import { Map as MapIcon } from '@lucide/svelte';
	import { MAP_HEIGHT, MAP_WIDTH } from '$lib/forkmind/constants';
	import type { MinimapModel } from '$lib/forkmind/types';

	type Props = {
		minimap: MinimapModel;
	};

	let { minimap }: Props = $props();
</script>

<section class="minimap" aria-label="小地图">
	<div class="minimap-head">
		<MapIcon size={14} />
		<span>小地图</span>
	</div>
	<svg width={MAP_WIDTH} height={MAP_HEIGHT} viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}>
		<rect class="map-bg" x="0" y="0" width={MAP_WIDTH} height={MAP_HEIGHT} rx="8" />
		{#each minimap.nodes as item (item.id)}
			<rect
				class={`map-node ${item.role}`}
				class:selected={item.selected}
				x={item.x}
				y={item.y}
				width={item.width}
				height={item.height}
				rx="2"
			/>
		{/each}
		<rect
			class="map-view"
			x={minimap.view.x}
			y={minimap.view.y}
			width={minimap.view.width}
			height={minimap.view.height}
			rx="3"
		/>
	</svg>
</section>

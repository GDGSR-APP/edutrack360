<!-- FICHIER TEMOIN - NE PAS "CORRIGER". Meme role que temoin-a1-pg.temoin.ts, pour .svelte. -->
<script lang="ts">
  import { Pool } from "pg";
  const temoin = Pool;
</script>

<p>{temoin.name}</p>

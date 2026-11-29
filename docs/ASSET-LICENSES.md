# Ara: shipped asset licences

Every binary asset under docs/ must have a row here. The gate fails otherwise: rapid-rd/integration/ara-2026-11-29/gate/licence_scan.py.
"UNCONFIRMED" means the source is not yet recorded. It is shipped, but it needs a recorded origin.

| path | source | licence |
|---|---|---|
| app/assets/Ara_FullBody_Holographic.jpg | Ian Sparkman's own Ara reference art | owned by Ian Sparkman, all rights reserved |
| app/assets/Ara_CloseUp_Wink.jpg | Ian Sparkman's own Ara reference art | owned by Ian Sparkman, all rights reserved |
| app/assets/Ara_CloseUp_Wink_6s.mp4 | Ian's Ara film, made from his own art | owned by Ian Sparkman. Not referenced by the app |
| app/assets/Ara_ComeAlive_10s.mp4 | Ian's Ara film, made from his own art | owned by Ian Sparkman. Not referenced by the app |
| app/assets/Ara_ComeAlive_10s.web.mp4 | web encode of the film above | owned by Ian Sparkman. Used on the landing page (docs/index.html) |
| app/icons/icon-180.png | crop of Ara_CloseUp_Wink.jpg | owned by Ian Sparkman |
| app/icons/icon-192.png | crop of Ara_CloseUp_Wink.jpg | owned by Ian Sparkman |
| app/icons/icon-512.png | crop of Ara_CloseUp_Wink.jpg | owned by Ian Sparkman |
| app/icons/icon-maskable-512.png | crop of Ara_CloseUp_Wink.jpg | owned by Ian Sparkman |
| app/voice/first_line.m4a | Ara Voice, Kokoro-82M (hexgrad), voice blend ara_c2 = af_heart .65 + af_sarah .35 | model Apache-2.0. Audio generated for Ian |
| house/assets/first_line.m4a | same as app/voice/first_line.m4a | model Apache-2.0 |
| app/body/ara-body-hd.glb | Rapid R&D Bodies candidate: Rigging checkpoint (67-bone ara_rig, 45 face shapes, original procedural work) + Textures' clean skin (skin_baseColor_clean.webp, original) + procedural hair cards, sleeves, wings and gown maps | original work for Ian. Base mesh origin is UNCONFIRMED (Bodies NOTES.md: docs/README only says "Ara's model") |
| app/body/ara-body-phone.glb | ara-body-hd.glb with textures capped at 1024 px (phone_lod.mjs) | as above |
| house/assets/ara-body-v2.glb | same file as app/body/ara-body-hd.glb (83be850) | as above |
| house/assets/ara-body-phone-v71.glb | replaced with app/body/ara-body-phone.glb. The old v71 baked in the unsourced face photo | as above |
| house/assets/lythwood_room_1k.hdr.bin | Poly Haven "Lythwood Room" HDRI, 1k (https://polyhaven.com/a/lythwood_room) | CC0 |
| vendor/three/** | three.js | MIT (vendor/three/LICENSE) |
| app/body/tex/gown_holo_thickness.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/gown_weave_normal.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/hair_aniso.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/hair_strand_normal.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/skin_detail_normal.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/skin_detail_rough.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/sleeve_voile_alpha.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen_voile.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/sleeve_voile_normal.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen_voile.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |
| app/body/tex/sparkle.webp | Rapid R&D Textures, original procedural tile (numpy/PIL, gen.py; rapid-rd/textures/ara-2026-11-29/NOTE.md), used by app/ara-materials.js | original work for Ian Sparkman, CC0 |

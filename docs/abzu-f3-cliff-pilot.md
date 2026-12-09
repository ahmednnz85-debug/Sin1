# F3 cliff pilot: Waterfall Valley
Developer Hub: `index.html?dev=1&level=A6_WaterfallValley`.

This is a visual pilot, not a new area or a full mountain replacement. Starting
point: `391f18572a4bc6cf1dd9fab90eccafd7f1165911` on the review branch.
The [in-game Vanaheim reference by Aaron Contreras](https://aaron3dart.artstation.com/projects/Rn8XVD)
and [Grotto Falls by Kat Tamburello](https://tamburello.artstation.com/projects/qQ8rWz)
were used for the hierarchy of main rock masses, bedding, and concentrated greenery.
No assets from those works are included.

- Two independently authored bank profiles and an asymmetric shore shoulder.
  Recessed visual backing is restricted to nonwalk, nonlake terrain. The
  stock raster supplies a continuous backing and is unchanged for collision.
- Reuses the existing Abzu photographic rock albedo and normals. Wetness and
  vegetation masking are local. The underlying forest and routes remain intact.
- The six existing drop sites use a curved width-varying visual ribbon and
  bounded splash; the F3 basins have asymmetric surfaces. Other falls and
  physical water, boat and terrain queries are unchanged.
- 3 bank meshes, 5,360 triangles, 147,280 bytes of mesh geometry in the tested
  A6 entry. Their materials reuse textures. The temporary height-field copy
  exists only with the stage and is not a GPU allocation.

Validation: previewed the repository runtime via Developer Hub on Chromium
with software WebGL and iPhone viewport/UA. Compared identical gorge and
shore views to the baseline; also viewed the geometry with neutral clay.
Passed 28 focused tests covering F3, Abzu traversal, local water, ivy and
existing camera regressions. Real keyboard movement in the test approach
advanced Sîn about 1.1 m without a blocked endpoint. Both screenshot sessions
had no recorded shader or page errors. The stage estimate was 89.8 MiB CPU and
279.0 MiB GPU vs. 89.7 and 278.9 for the previous review branch in the same
probe. These are estimates, not device memory or real iPhone performance.
The lake shot is the boat's viewing height, not a live sailing test.

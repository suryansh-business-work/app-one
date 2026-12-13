package cloud.dashapp.client

/**
 * The DashApp pixel cloud (the website's animated logo, viewBox 47×20) as plain geometry and keyframe maths, so the
 * drawing in [DashAppLogo] only paints what these functions say.
 *
 * - Pixels: 2×2 squares on seven rows, every 3 units; each fades in a wave (2.4 s, 1 → 0.32 → 1 between 0 % and
 *   32 %, then still until 100 %), delayed by its column so the wave runs left to right.
 * - Trails: three red speed lines on the left that slide 3 units right and brighten (1.2 s, peak at 45 %).
 */
object PixelCloud {
    const val WIDTH = 47f
    const val HEIGHT = 20f
    const val PIXEL = 2f

    const val WAVE_MS = 2400L
    const val TRAIL_MS = 1200L
    private const val STEP = 3
    private const val FIRST_COLUMN = 12
    private const val COLUMN_DELAY_MS = 65L
    private const val TRAIL_DELAY_MS = 130L

    private const val WAVE_LOW_AT = 0.15f
    private const val WAVE_BACK_AT = 0.32f
    private const val WAVE_LOW = 0.32f
    private const val TRAIL_PEAK_AT = 0.45f
    private const val TRAIL_DIM = 0.45f
    const val TRAIL_SHIFT = 3f

    data class Pixel(
        val x: Int,
        val y: Int,
    ) {
        /** The wave reaches this column later: 65 ms per column from the cloud's left edge. */
        val delayMs: Long get() = (x - FIRST_COLUMN) / STEP * COLUMN_DELAY_MS
    }

    data class Trail(
        val y: Int,
        val length: Int,
        val delayMs: Long,
    )

    /** Rows as `[y, first x, last x]`. */
    private val rows =
        listOf(
            Triple(0, 27, 33),
            Triple(3, 24, 36),
            Triple(6, 18, 42),
            Triple(9, 15, 42),
            Triple(12, 12, 45),
            Triple(15, 12, 45),
            Triple(18, 15, 42),
        )

    val pixels: List<Pixel> =
        rows.flatMap { (y, start, end) -> (start..end step STEP).map { Pixel(it, y) } }

    val trails: List<Trail> =
        listOf(Trail(6, 5, 0), Trail(12, 8, TRAIL_DELAY_MS), Trail(18, 5, TRAIL_DELAY_MS * 2))

    /** CSS `ease-in-out` (cubic-bezier .42 0 .58 1) is close enough to smoothstep at this size. */
    fun ease(p: Float): Float {
        val t = p.coerceIn(0f, 1f)
        return t * t * (3 - 2 * t)
    }

    /** Where in its cycle an animation is at [timeMs], or null before its delay has passed (it shows its base style). */
    fun progress(
        timeMs: Long,
        delayMs: Long,
        durationMs: Long,
    ): Float? {
        val t = timeMs - delayMs
        if (t < 0) return null
        return (t % durationMs).toFloat() / durationMs
    }

    /** The wave's opacity at cycle fraction [p]. */
    fun waveOpacity(p: Float): Float =
        when {
            p < WAVE_LOW_AT -> lerp(1f, WAVE_LOW, ease(p / WAVE_LOW_AT))
            p < WAVE_BACK_AT -> lerp(WAVE_LOW, 1f, ease((p - WAVE_LOW_AT) / (WAVE_BACK_AT - WAVE_LOW_AT)))
            else -> 1f
        }

    /** A trail's shift to the right (viewBox units) and its opacity at cycle fraction [p]. */
    fun trailAt(p: Float): Pair<Float, Float> {
        val k =
            if (p < TRAIL_PEAK_AT) {
                ease(p / TRAIL_PEAK_AT)
            } else {
                1f - ease((p - TRAIL_PEAK_AT) / (1f - TRAIL_PEAK_AT))
            }
        return lerp(0f, TRAIL_SHIFT, k) to lerp(TRAIL_DIM, 1f, k)
    }

    fun pixelOpacity(
        pixel: Pixel,
        timeMs: Long,
    ): Float = progress(timeMs, pixel.delayMs, WAVE_MS)?.let(::waveOpacity) ?: 1f

    /** Shift and opacity of a trail; before its delay it stands still and fully drawn, as in the browser. */
    fun trail(
        trail: Trail,
        timeMs: Long,
    ): Pair<Float, Float> = progress(timeMs, trail.delayMs, TRAIL_MS)?.let(::trailAt) ?: (0f to 1f)

    private fun lerp(
        a: Float,
        b: Float,
        k: Float,
    ) = a + (b - a) * k
}

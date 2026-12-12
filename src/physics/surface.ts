/**
 * Per-surface tire grip. Values are starting guesses for an arcade-sim feel,
 * to be tuned on a phone; they are not measured data.
 *  muPeak     friction coefficient at the peak of the slip curve
 *  muSlide    fraction of the peak once fully sliding (below 1: falls off; above 1: loose
 *             surfaces where a sideways tire digs in and grips harder)
 *  peakSlip   slip angle (rad) where lateral force peaks; loose surfaces peak later
 *  falloff    how far past the peak (in peak-slip units) the curve reaches muSlide
 *  rolling    rolling resistance coefficient
 */
export type SurfaceId = 'gravel' | 'tarmac' | 'snow' | 'grass';

export interface Surface {
  id: SurfaceId;
  muPeak: number;
  muSlide: number;
  peakSlip: number;
  falloff: number;
  rolling: number;
}

export const SURFACES: Record<SurfaceId, Surface> = {
  tarmac: { id: 'tarmac', muPeak: 1.2, muSlide: 0.82, peakSlip: 0.1, falloff: 1.2, rolling: 0.013 },
  // Loose gravel: grip builds slowly to a big slip angle and then keeps
  // climbing a little as the sideways tire digs into the loose stones (muSlide
  // above 1). The fast way through a corner is sideways.
  gravel: { id: 'gravel', muPeak: 1.0, muSlide: 1.15, peakSlip: 0.3, falloff: 2.0, rolling: 0.025 },
  // Packed snow on studded rally tires: well under gravel, far better than a road car on snow.
  snow: { id: 'snow', muPeak: 0.75, muSlide: 0.95, peakSlip: 0.3, falloff: 3.0, rolling: 0.03 },
  grass: { id: 'grass', muPeak: 0.7, muSlide: 0.85, peakSlip: 0.25, falloff: 2.5, rolling: 0.06 },
};

import type { Topic } from "./types";

/**
 * Sample topics offered on the home page. The notes are the reference the
 * grader checks against, so each statement here has to be one a textbook
 * would stand behind.
 */

const TOPIC_NAMES = {
  photosynthesis: "Photosynthesis",
  bigO: "Big-O notation",
  paging: "Paging and segmentation",
  tcp: "How TCP works",
  elasticity: "Demand, supply and elasticity",
  biasVariance: "Bias and variance",
} as const;

const NOTES = {
  photosynthesis: `Photosynthesis
- Occurs in the chloroplasts, mainly in the mesophyll cells of the leaf
- Chlorophyll absorbs light energy, mostly red and blue wavelengths; green light is reflected
- Overall reaction: 6 CO2 + 6 H2O + light energy -> C6H12O6 + 6 O2
- Light-dependent reactions take place in the thylakoid membranes; they produce ATP and NADPH and split water, releasing O2
- The Calvin cycle takes place in the stroma; it uses ATP and NADPH to fix CO2 into glucose
- The rate is limited by light intensity, CO2 concentration and temperature
- Glucose is stored as starch
- Respiration, which releases energy from glucose, takes place in the mitochondria`,

  bigO: `Big-O notation
- Big-O describes how an algorithm's running time grows as the input size n grows
- It is an upper bound that ignores constant factors and lower-order terms
- O(1) is constant time, for example indexing into an array
- O(log n) grows very slowly, for example binary search on a sorted array
- O(n) is a single pass over the input, for example linear search
- O(n log n) is the growth rate of efficient sorts such as merge sort and heapsort
- O(n^2) comes from looping over the input twice, for example insertion sort and bubble sort
- O(2^n) comes from trying every subset, for example brute-force subset enumeration
- For large n, the growth rate matters far more than constant factors
- The worst case is the usual case analysed; an average case needs assumptions about the input distribution`,

  paging: `Paging and segmentation
- Both paging and segmentation map virtual addresses to physical addresses
- Paging splits virtual memory into fixed-size pages and physical memory into frames of the same size
- A page table maps each virtual page number to a frame number; the offset inside the page is unchanged
- Paging removes external fragmentation but can leave internal fragmentation in a process's last page
- Segmentation splits memory into variable-size segments that match logical units such as code, stack and heap
- Segmentation is visible to the programmer; paging is transparent to the programmer
- Segmentation suffers from external fragmentation because segments vary in size
- The TLB caches recent translations so a reference does not need an extra memory access
- A page fault occurs when a referenced page is not in physical memory and must be loaded from disk`,

  tcp: `How TCP works
- TCP is a connection-oriented, reliable transport-layer protocol
- A connection opens with a three-way handshake: SYN, then SYN-ACK, then ACK
- Sequence numbers let the receiver reorder segments and detect duplicates
- TCP acknowledges data cumulatively and retransmits when an acknowledgement does not arrive before a timer expires
- Flow control uses a receive window that the receiver advertises
- Congestion control (slow start, congestion avoidance, fast recovery) limits the sender's rate so the network is not overloaded
- A connection closes with FIN and ACK segments
- UDP, by contrast, is connectionless with no delivery guarantee, no ordering and no congestion control`,

  elasticity: `Demand, supply and elasticity
- The law of demand: as price falls, quantity demanded rises, all else equal
- The law of supply: as price rises, quantity supplied rises, all else equal
- The equilibrium price is the one at which quantity demanded equals quantity supplied
- A shortage pushes the price up; a surplus pushes it down
- Price elasticity of demand is the percentage change in quantity demanded divided by the percentage change in price
- Demand is elastic when the absolute value of that ratio is greater than 1 and inelastic when it is less than 1
- Demand is more elastic when there are close substitutes and when the good is a luxury rather than a necessity
- A change in price moves along the curve; a change in anything else shifts the curve`,

  biasVariance: `Bias and variance
- Bias is error from overly simple assumptions; a high-bias model underfits the training data
- Variance is error from sensitivity to the particular training set; a high-variance model overfits
- The bias-variance trade-off: lowering one usually raises the other
- More training data lowers variance but does not lower bias
- A more complex model lowers bias and raises variance
- Regularisation such as L2 weight decay lowers variance by penalising large weights
- Cross-validation estimates how well a model generalises to unseen data
- A large gap between training error and validation error signals overfitting`,
} as const;

export type SeedKey = keyof typeof NOTES;

export const SEED_TOPICS: Topic[] = (Object.keys(NOTES) as SeedKey[]).map((key) => ({
  id: `seed-${key}`,
  title: TOPIC_NAMES[key],
  notes: NOTES[key],
  createdAt: 0,
  updatedAt: 0,
  seed: true,
}));

export const SEED_IDS = new Set(SEED_TOPICS.map((topic) => topic.id));

/** The sample explanation used in the demo and in tests. It gets most things right and places photosynthesis in the wrong organelle. */
export const SAMPLE_TRANSCRIPT =
  "Okay, so photosynthesis is basically how plants make their own food. Um, they take in carbon dioxide from the air and water from the soil, and using sunlight they convert those into glucose. The green pigment is chlorophyll, and it's what captures the light energy. I think it reflects the green light, which is why leaves look green. The glucose gets stored as starch, and then respiration breaks it back down to release energy. Oh, and oxygen is given off as a by-product. I'm pretty sure all of this happens inside the mitochondria.";

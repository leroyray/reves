/** The neurotransmitters, where they are made and where they act. Marks such as {haas08} name papers. */
export interface Transmitter {
  id: string
  name: string
  /** Shown under the name */
  kind: string
  /** In the Default and the Cyberpunk theme */
  color: [string, string]
  about: string
  works: string
  does: string[]
  /** Its role in psychiatric and psychological conditions */
  conditions: Array<{ name: string; text: string }>
  /** Regions with the cells that make it. Empty when they are all over the brain. */
  made: string[]
  /** Regions where it has a well described effect */
  acts: string[]
}

const CORTEX = ['frontal-pole', 'dlpfc', 'sfg', 'ifg', 'ofc', 'precentral', 'postcentral', 'spl', 'ipl', 'precuneus', 'stg', 'itg', 'temporal-pole', 'fusiform', 'occipital', 'acc', 'pcc', 'insula', 'parahippocampal']

export const TRANSMITTERS: Transmitter[] = [
  {
    id: 'glutamate', name: 'Glutamate', kind: 'Main excitatory neurotransmitter', color: ['#5ea878', '#8fe0c8'],
    about: 'Glutamate is the main signal that nerve cells use to excite each other {zhou14}. It is used throughout the brain, so most of the model is coloured.',
    works: 'A cell releases glutamate from small packets at its endings. It then acts on receptors such as NMDA on the next cell. Transporters quickly clear it away, because too much of it can overexcite cells and kill them {zhou14}.',
    does: ['Carries fast signals between nerve cells {zhou14}', 'Must be kept in balance by constant removal {zhou14}'],
    conditions: [
      { name: 'Schizophrenia', text: 'Drugs that block NMDA receptors can cause symptoms like those of schizophrenia, which led to the glutamate theory of the illness {moghaddam12}. A meta-analysis of brain scans found raised glutamate-related measures in several areas {merritt16}.' },
      { name: 'Depression', text: 'A single dose of ketamine, which blocks NMDA receptors, relieved depression within two hours in a small trial of 18 people with treatment-resistant depression. For about a third, the effect lasted at least a week {zarate06}. Depression and long stress are linked to damage in both glutamate and GABA cells {duman19}.' },
      { name: 'Other conditions', text: 'Disturbed glutamate signalling has also been reported in addiction, Alzheimer\u2019s disease and autism {moghaddam12}.' }
    ],
    made: [], acts: [...CORTEX, 'hippocampus', 'amygdala', 'thalamus', 'subthalamic', 'caudate', 'putamen', 'accumbens', 'cerebellum']
  },
  {
    id: 'acetylcholine', name: 'Acetylcholine', kind: 'Neuromodulator for attention and memory', color: ['#d49a47', '#ffd08a'],
    about: 'Acetylcholine changes how circuits respond, so that the brain adapts to what is happening around you {picciotto12}.',
    works: 'Much of it in the cortex and hippocampus comes from the basal forebrain {ballinger16}{hampel18}. It makes the cortex more sensitive to outside signals and quiets the chatter within the cortex, which sharpens attention {higley14}.',
    does: ['Supports attention {higley14}', 'Supports learning and memory {hampel18}', 'Helps you respond to your surroundings {picciotto12}'],
    conditions: [
      { name: 'Alzheimer\u2019s disease', text: 'The cells of the basal forebrain that make it degenerate {hampel18}. Donepezil slows its breakdown and gives small benefits in thinking and daily life over 12 to 24 weeks {birks18}.' },
      { name: 'Schizophrenia', text: 'Xanomeline-trospium acts on acetylcholine receptors instead of blocking dopamine receptors. In a five-week trial, it reduced symptoms more than placebo {kaul24}.' },
      { name: 'Depression and anxiety', text: 'Stress raises acetylcholine. When it stays high, it may contribute to symptoms of anxiety and depression {higley14}.' }
    ],
    made: ['basal-forebrain'], acts: [...CORTEX, 'hippocampus', 'amygdala', 'thalamus', 'caudate', 'putamen', 'accumbens']
  },
  {
    id: 'histamine', name: 'Histamine', kind: 'Neuromodulator for wakefulness', color: ['#d66f80', '#ff9db0'],
    about: 'Histamine is known from allergies, but in the brain it is a messenger that keeps you awake and attentive {haas08}.',
    works: 'Only one place makes it, the tuberomammillary nucleus in the rear hypothalamus. Its cells reach the whole brain and are active only while you are awake {haas08}. H1 and H2 receptors mostly excite cells, and H3 receptors act as a brake on release {haas08}.',
    does: ['Keeps you awake {haas08}{scammell19}', 'Supports attention {haas08}', 'Takes part in appetite, daily rhythms and learning {haas08}'],
    conditions: [
      { name: 'Narcolepsy', text: 'Pitolisant, which raises histamine release through H3 receptors, reduced daytime sleepiness more than placebo {dauvilliers13}.' },
      { name: 'Insomnia', text: 'A low dose of doxepin improved sleep in older adults with chronic insomnia over 12 weeks {krystal10}. Doxepin blocks H1 receptors {scammell19}.' },
      { name: 'Other conditions', text: 'Changes in the histamine system have been reported in depression {shan15}, Tourette syndrome, Parkinson\u2019s disease and addictive behaviour {panula13}. Whether they are a cause is not settled {shan15}.' }
    ],
    made: ['hypothalamus'], acts: [...CORTEX, 'thalamus', 'hippocampus', 'amygdala', 'caudate', 'putamen', 'accumbens', 'basal-forebrain']
  },
  {
    id: 'norepinephrine', name: 'Norepinephrine', kind: 'Neuromodulator for alertness, also called noradrenaline', color: ['#5b8def', '#9fb4ff'],
    about: 'Norepinephrine sets how alert you are and helps important signals stand out {berridge03}.',
    works: 'Most of it comes from the locus ceruleus, a tiny nucleus in the pons {schwarz15}. Its effect depends on the amount. A moderate level helps the prefrontal cortex, while the high level released under stress weakens it {arnsten09}.',
    does: ['Regulates waking and arousal {berridge03}', 'Affects attention, working memory and self-control {chamberlain13}', 'Strengthens emotional memories {chamberlain13}'],
    conditions: [
      { name: 'Depression', text: 'It affects motivation and thinking in depression {moret11}. Medicines such as SNRIs raise both serotonin and norepinephrine {moret11}. In a large meta-analysis, all 21 antidepressants studied worked better than placebo {cipriani18}.' },
      { name: 'ADHD', text: 'Medicines that act on norepinephrine may help through better attention and self-control {chamberlain13}. A meta-analysis compared them with stimulants, and preferred methylphenidate for children and amphetamines for adults as short-term first choices {cortese18}.' },
      { name: 'Anxiety disorders', text: 'Long stress can disturb the norepinephrine system and turn a normal stress response into a harmful one {goddard10}. SNRIs are among the first-choice medicines {bandelow17}.' },
      { name: 'PTSD', text: 'Prazosin blocks one of its receptors. Early trials suggested that it reduces nightmares, but a larger trial in veterans found no benefit over placebo {raskind18}.' }
    ],
    made: ['locus-ceruleus'], acts: [...CORTEX, 'hippocampus', 'amygdala', 'thalamus', 'hypothalamus', 'cerebellum', 'basal-forebrain']
  },
  {
    id: 'locus-ceruleus', name: 'Locus ceruleus', kind: 'A nucleus, not a neurotransmitter: the main source of norepinephrine', color: ['#3ea89e', '#7fd8ff'],
    about: 'The locus ceruleus, or coeruleus, is a tiny pair of nuclei in the pons. It supplies most of the norepinephrine in the brain {schwarz15}.',
    works: 'Short bursts of firing help you act on something relevant. Steady, higher firing goes with letting go of a task and looking around for something better {astonjones05}. Different groups of its cells can have different roles {poe20}.',
    does: ['Starts and maintains waking {berridge03}', 'Balances focus and exploration {astonjones05}', 'Prepares the brain and body for a threat {morris20}'],
    conditions: [
      { name: 'PTSD', text: 'People with PTSD had stronger responses to sudden loud sounds here, along with stronger startle and heart rate responses {naegeli18}.' },
      { name: 'Anxiety', text: 'Long stress makes it react more strongly to later stress. In animals, this comes with anxiety-like behaviour {morris20}.' },
      { name: 'Alzheimer\u2019s and Parkinson\u2019s disease', text: 'It is damaged early in both {betts19}. It is often the first place where Alzheimer-related changes appear, and most people have slight tau changes there by their mid-20s {mather16}. MRI scans of it are being studied as an early marker {betts19}.' }
    ],
    made: ['locus-ceruleus'], acts: [...CORTEX, 'hippocampus', 'amygdala', 'thalamus', 'hypothalamus', 'cerebellum', 'basal-forebrain']
  },
  {
    id: 'serotonin', name: 'Serotonin', kind: 'Neuromodulator with many roles, also called 5-HT', color: ['#9b7cf5', '#c9a6ff'],
    about: 'Serotonin adjusts almost every function of the brain a little, instead of controlling a single one {charnay10}.',
    works: 'Its cells lie mainly in the raphe nuclei and reach nearly every region {charnay10}. They form several subsystems with different targets {okaty19}. A transporter takes serotonin back up after release, and SSRIs block this step {charnay10}.',
    does: ['Modulates many body and brain functions {charnay10}', 'Works through several subsystems with different roles {okaty19}'],
    conditions: [
      { name: 'Depression', text: 'A review of the evidence found no consistent support for the idea that depression is caused by low serotonin {moncrieff23}. Other researchers say this goes too far and that serotonin is involved {jauhar23}. Separately, antidepressants, many of which act on serotonin, worked better than placebo in 522 trials {cipriani18}.' },
      { name: 'Anxiety disorders', text: 'SSRIs and SNRIs are first-choice medicines, and cognitive behavioural therapy is the talking therapy with the best evidence {bandelow17}.' },
      { name: 'Obsessive-compulsive disorder', text: 'In short trials, people taking SSRIs were almost twice as likely to improve as those taking placebo {soomro08}.' }
    ],
    made: ['raphe'], acts: [...CORTEX, 'hippocampus', 'amygdala', 'thalamus', 'hypothalamus', 'caudate', 'putamen', 'accumbens', 'midbrain-da', 'cerebellum']
  },
  {
    id: 'dopamine', name: 'Dopamine', kind: 'Neuromodulator for motivation, learning and movement', color: ['#7c8cf5', '#ff8ac6'],
    about: 'Dopamine helps you learn what is worth doing, gives you the drive to do it and supports movement {klein19}{schultz16}.',
    works: 'Most of it comes from the substantia nigra and the ventral tegmental area {bjorklund07}. Its cells signal the difference between the reward you got and the one you expected. It is therefore more of a teaching signal than a pleasure chemical {schultz16}.',
    does: ['Teaches from better or worse results than expected {schultz16}', 'Supports motivation and goal-directed behaviour {morales17}', 'Supports movement and habits {redgrave10}', 'Affects thinking through the prefrontal cortex {klein19}'],
    conditions: [
      { name: 'Schizophrenia', text: 'Psychosis is linked to too much dopamine activity in the striatum {howes09}, above all in its upper part {mccutcheon19}. Most antipsychotics block dopamine D2 receptors {kaul24}. They differ a little in effect and more in side effects {huhn19}.' },
      { name: 'Addiction', text: 'Addictive drugs create an exaggerated dopamine signal {schultz16}. With repeated use, ordinary rewards have less effect and self-control weakens {volkow16}.' },
      { name: 'ADHD', text: 'Adults with ADHD who were not on medicine had fewer dopamine markers in the reward pathway, and this was related to inattention {volkow09}.' },
      { name: 'Depression', text: 'Changes in the pathway from the ventral tegmental area to the nucleus accumbens are linked to loss of pleasure {russo13}.' },
      { name: 'Parkinson\u2019s disease', text: 'Dopamine is lost mainly in the rear putamen, so habits and automatic movements suffer first {redgrave10}.' }
    ],
    made: ['midbrain-da'], acts: ['caudate', 'putamen', 'accumbens', 'dlpfc', 'frontal-pole', 'sfg', 'ofc', 'acc', 'amygdala', 'hippocampus']
  }
]

export const transmitterOf = (id: string | null): Transmitter | undefined => TRANSMITTERS.find((t) => t.id === id)

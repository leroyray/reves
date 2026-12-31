/**
 * What each part of the brain does. A mark such as {squire11} names the paper that the words
 * before it come from. The papers are in data/sources.json.
 */
export type RegionGroup = 'Cerebral cortex' | 'Limbic system' | 'Basal ganglia' | 'Diencephalon' | 'Brainstem' | 'Cerebellum' | 'White matter' | 'Basal forebrain'

export interface Region {
  id: string
  group: RegionGroup
  name: string
  latin: string
  /** Other words people search for */
  also?: string
  /** What it is */
  about: string
  /** How it does its work */
  works: string
  does: string[]
  /** Its part in psychiatric, psychological and neurological conditions */
  health: string
  /** Said when the part is not in the atlas and is drawn as a simple shape */
  marker?: string
}

export const REGIONS: Region[] = [
  // Frontal lobe
  {
    id: 'frontal-pole', group: 'Cerebral cortex', name: 'Frontal pole', latin: 'polus frontalis', also: 'frontopolar anterior prefrontal cortex BA10',
    about: 'The very front of the brain, and the foremost part of the prefrontal cortex. It sits at the top of the system that guides decisions {koechlin07}.',
    works: 'Most of the prefrontal cortex handles one task at a time. The frontal pole works with its neighbours to keep a second plan on hold while the first one runs, and compares how rewarding each is expected to be {koechlin07}.',
    does: ['Holds a long-term plan while you deal with something else {koechlin07}', 'Helps you return to the plan you put aside {koechlin07}', 'Helps you try a new course of action when it may pay off more {koechlin07}'],
    health: 'Its capacity is small, which is one reason juggling several plans is hard {koechlin07}. The prefrontal cortex as a whole is very sensitive to stress, and even mild stress that you cannot control can quickly weaken it {arnsten09}.'
  },
  {
    id: 'dlpfc', group: 'Cerebral cortex', name: 'Dorsolateral prefrontal cortex', latin: 'gyrus frontalis medius', also: 'middle frontal gyrus DLPFC prefrontal working memory executive function',
    about: 'The outer side of the prefrontal cortex, on the middle frontal gyrus. It is central to cognitive control, which means steering thoughts and actions towards a goal {miller01}{friedman22}.',
    works: 'Its cells keep a pattern of activity going that stands for the current goal. That pattern sends bias signals to other areas, so the pathways that suit the goal win over habits and distractions {miller01}.',
    does: ['Keeps information in mind and updates it, known as working memory {friedman22}', 'Switches between tasks or rules {friedman22}', 'Holds back automatic responses that do not fit the goal {friedman22}'],
    health: 'Stress chemicals can quickly switch off these abilities, and long stress changes the shape of its nerve cells. This helps explain why planning and concentration suffer in many mental illnesses {arnsten09}. In schizophrenia, the thalamus is less connected with prefrontal networks than usual {anticevic14}.'
  },
  {
    id: 'sfg', group: 'Cerebral cortex', name: 'Superior frontal gyrus', latin: 'gyrus frontalis superior', also: 'supplementary motor area SMA pre-SMA medial prefrontal',
    about: 'A long fold along the top of the frontal lobe. Its front part belongs to the prefrontal cortex. Towards the back, on the inner side, it holds the supplementary motor areas {sfg06}{nachev08}.',
    works: 'The front part joins in when a task needs you to monitor and rework what you hold in mind, not only store it {sfg06}. The supplementary motor areas link thinking to action, so they are active around chosen and ordered movements {nachev08}.',
    does: ['Supports demanding working memory, above all for places and positions {sfg06}', 'Connects intentions with movements {nachev08}', 'Takes part in the network that directs attention on purpose {corbetta02}'],
    health: 'People with damage to the left superior frontal gyrus have lasting trouble with working memory, and the harder the task, the larger the problem {sfg06}.'
  },
  {
    id: 'ifg', group: 'Cerebral cortex', name: 'Inferior frontal gyrus', latin: 'gyrus frontalis inferior', also: "Broca's area speech language inhibition operculum",
    about: "The lowest fold on the side of the frontal lobe. On the left it includes Broca's area, known for its role in speech {flinker15}.",
    works: "Before you say a word, Broca's area turns the word into a plan for the mouth and passes it to the motor cortex. It is mostly quiet while you are actually speaking {flinker15}. The right side works more like a brake that can slow or stop an action {aron14}.",
    does: ['Prepares the sounds of words, left side {flinker15}', 'Stops or pauses a response, right side {aron14}', 'Reacts to sudden, important events together with the temporoparietal cortex, mainly on the right {corbetta02}'],
    health: 'Trouble with the brake on the right side may underlie disorders in which responses are hard to control {aron14}.'
  },
  {
    id: 'ofc', group: 'Cerebral cortex', name: 'Orbitofrontal cortex', latin: 'gyri orbitales et gyrus rectus', also: 'orbital gyri gyrus rectus ventromedial prefrontal reward emotion OFC',
    about: 'The underside of the frontal lobe, just above the eyes. It represents how rewarding or unpleasant things are {rolls20}.',
    works: 'Earlier areas work out what something is. The orbitofrontal cortex adds what it is worth. Its inner part responds to rewards, and its outer part to punishment or to a reward that fails to come {rolls20}. Its exact job is still debated, and several older ideas about it do not hold up well {stalnaker15}.',
    does: ['Gives value to tastes, smells, touch and sights {rolls20}', 'Notices when an expected reward does not come {rolls20}', 'Feeds value into emotions and decisions {rolls20}'],
    health: 'One theory links depression to an outer part that reacts too strongly to missing rewards and an inner part that reacts too weakly to rewards {rolls20}. The orbitofrontal cortex is also a main part of the reward circuit {haber10}.'
  },
  {
    id: 'precentral', group: 'Cerebral cortex', name: 'Primary motor cortex', latin: 'gyrus precentralis', also: 'precentral gyrus M1 movement homunculus paracentral',
    about: 'A strip in front of the central sulcus that sends movement signals to the body {lemon08}{gordon23}.',
    works: 'Its signals travel down the corticospinal tract to the spinal cord. Some fibres connect directly to the nerve cells that drive muscles, and work alongside less direct routes {lemon08}. Areas for the foot, hand and mouth lie along the strip. Between them are regions that link movement planning with the body, such as posture and arousal {gordon23}.',
    does: ['Drives precise movements of the hand, foot and mouth {gordon23}', 'Helps coordinate whole-body action {gordon23}', 'Works as part of a larger motor network, not as a lone commander {lemon08}'],
    health: 'The regions in between connect to a network for action and body control. Researchers have suggested this as one way that body and mind are tied together {gordon23}.'
  },
  // Parietal lobe
  {
    id: 'postcentral', group: 'Cerebral cortex', name: 'Primary somatosensory cortex', latin: 'gyrus postcentralis', also: 'postcentral gyrus S1 touch proprioception parietal',
    about: 'A strip behind the central sulcus that receives touch and body position signals {delhaye18}.',
    works: 'Sensors in the skin, muscles and joints turn pressure and stretch into nerve signals. These pass through the spinal cord or brainstem and the thalamus before they reach this strip, where different areas work out shape, motion and texture {delhaye18}.',
    does: ['Senses touch, shape and texture {delhaye18}', 'Tracks where your limbs are without looking {delhaye18}', 'Gives feedback that helps you handle objects {delhaye18}'],
    health: 'In schizophrenia, the thalamus is more strongly connected with sensory and motor cortex than usual. The degree of this was related to symptoms, and may reflect weaker filtering of sensations {anticevic14}.'
  },
  {
    id: 'spl', group: 'Cerebral cortex', name: 'Superior parietal lobule', latin: 'lobulus parietalis superior', also: 'parietal lobe attention body',
    about: 'The upper part of the parietal lobe, behind the somatosensory cortex. It keeps track of your body and of where to look and act {wolpert98}{corbetta02}.',
    works: 'It combines what you sense with the movements you have just made, and stores the result as a running estimate of the state of your body {wolpert98}. Along its lower edge, in the intraparietal sulcus, are areas that direct attention to what matters for your goal {corbetta02}.',
    does: ['Maintains an inner picture of the body {wolpert98}', 'Directs attention on purpose {corbetta02}', 'Holds several maps of the visual field in the nearby sulcus {wandell07}'],
    health: 'A patient with damage here lost track of an arm when it was out of sight, because the inner picture faded {wolpert98}.'
  },
  {
    id: 'ipl', group: 'Cerebral cortex', name: 'Inferior parietal lobule', latin: 'lobulus parietalis inferior', also: "angular gyrus supramarginal gyrus Wernicke's area language temporoparietal operculum",
    about: 'The lower part of the parietal lobe, made of the angular gyrus and the supramarginal gyrus. It lies where touch, hearing and sight meet {seghier13}{binder17}.',
    works: 'The angular gyrus combines information from several senses and links it to what you know, so that events make sense {seghier13}. The supramarginal gyrus on the left helps you retrieve the sounds of words {binder17}.',
    does: ['Supports reading, meaning and numbers {seghier13}', 'Helps with memory retrieval and understanding other people {seghier13}', 'Retrieves word sounds for speaking and short-term memory {binder17}', 'Shifts attention to unexpected events, mainly on the right {corbetta02}'],
    health: 'Damage on the left near the supramarginal gyrus can cause conduction aphasia: people mix up speech sounds but still understand words {binder17}. Attention networks in this area are disrupted in spatial neglect, in which one side of space is ignored {corbetta02}.'
  },
  {
    id: 'precuneus', group: 'Cerebral cortex', name: 'Precuneus', latin: 'precuneus', also: 'default mode network self parietal',
    about: 'The inner surface of the parietal lobe, hidden between the two halves of the brain. It is among the areas that use the most energy at rest {cavanna06}.',
    works: 'It belongs to the default network, which is active when attention turns inwards, for example to memories {buckner08}. Its activity drops for a while when you focus on an outside task {cavanna06}.',
    does: ['Pictures scenes and places in the mind {cavanna06}', 'Helps recall events from your own life {cavanna06}', 'Supports the first-person point of view and the sense that you cause your actions {cavanna06}'],
    health: 'The default network, which it is part of, has been studied in schizophrenia, autism and Alzheimer\u2019s disease {buckner08}.'
  },
  // Temporal lobe
  {
    id: 'stg', group: 'Cerebral cortex', name: 'Superior temporal gyrus', latin: 'gyrus temporalis superior', also: "auditory cortex hearing speech Wernicke's area planum temporale Heschl",
    about: 'The top fold of the temporal lobe. It includes the auditory cortex and areas that analyse speech {hickok07}.',
    works: 'After sounds are analysed here, speech follows two routes. A lower route on both sides leads to meaning. An upper route, mostly on the left, connects sounds with the movements needed to say them {hickok07}.',
    does: ['Analyses sounds and speech {hickok07}', 'Starts the route from speech sounds to meaning {hickok07}', 'Helps retrieve the sound form of words, left rear part {binder17}'],
    health: 'Many MRI studies of schizophrenia find differences in this gyrus, most often a smaller volume. A number of them relate this to hallucinations or disordered thinking {sun09}.'
  },
  {
    id: 'itg', group: 'Cerebral cortex', name: 'Middle and inferior temporal gyri', latin: 'gyrus temporalis medius et inferior', also: 'object recognition semantic memory ventral stream',
    about: 'The lower side of the temporal lobe. It is a late stage of the visual pathway that recognises what you see {conway18}, and part of the network for meaning {ralph17}.',
    works: 'Visual information passes through a series of stages from back to front. At each stage, neighbouring patches handle different things, such as faces, colours and scenes {conway18}. The network for meaning links this with sounds, words and actions {ralph17}.',
    does: ['Recognises objects, faces and scenes {conway18}', 'Helps you use general knowledge about things and words {ralph17}'],
    health: 'When the network for meaning breaks down, people can lose the meaning of words and objects, or lose control over which meaning they use. Which of the two depends on the part that is damaged {ralph17}.'
  },
  {
    id: 'temporal-pole', group: 'Cerebral cortex', name: 'Temporal pole', latin: 'polus temporalis', also: 'anterior temporal social semantic dementia',
    about: 'The front tip of the temporal lobe, close to the amygdala and the orbitofrontal cortex {olson07}.',
    works: 'It is thought to connect detailed perceptions, such as a face or a voice, with an emotional response {olson07}. The front of the temporal lobe also acts as a hub that joins sights, sounds and words into one concept {ralph17}.',
    does: ['Links people and things with feelings {olson07}', 'Helps with recognising faces and understanding what others think {olson07}', 'Brings together the features of a concept {ralph17}'],
    health: 'In semantic dementia, the front of the temporal lobes wastes away and people slowly lose the meaning of words and things {ralph17}.'
  },
  {
    id: 'fusiform', group: 'Cerebral cortex', name: 'Fusiform gyrus', latin: 'gyrus fusiformis', also: 'occipitotemporal face area FFA faces reading',
    about: 'A long fold on the underside of the temporal and occipital lobes, used for high-level vision {weiner16}.',
    works: 'Its two sides, divided by a shallow groove, differ in cell structure and in what they respond to {weiner16}. One patch, the fusiform face area, responds much more to faces than to other things {kanwisher06}.',
    does: ['Recognises faces {kanwisher06}', 'Recognises objects {weiner16}', 'Takes part in reading {weiner16}'],
    health: 'Damage around this area can cause prosopagnosia, in which people can see a face but cannot tell whose it is {kanwisher06}.'
  },
  // Occipital lobe
  {
    id: 'occipital', group: 'Cerebral cortex', name: 'Visual cortex', latin: 'lobus occipitalis', also: 'occipital lobe V1 cuneus lingual gyrus sight vision',
    about: 'The back of the brain, where signals from the eyes are first analysed by the cortex {wandell07}.',
    works: 'It is laid out as a set of maps. Cells next to each other respond to neighbouring spots in what you see {wandell07}. Early maps handle simple features, and later areas respond to more complex things such as motion, objects and places {grill04}.',
    does: ['Maps the visual field, several times over {wandell07}', 'Analyses features such as edges, colour and motion {grill04}', 'Passes information on to areas that recognise objects {grill04}'],
    health: 'Because the maps follow the visual field, damage to one spot causes loss of sight in the matching part of the view {wandell07}.'
  },
  // Cingulate, insula and nearby
  {
    id: 'acc', group: 'Limbic system', name: 'Anterior cingulate cortex', latin: 'gyrus cinguli, pars anterior', also: 'ACC subgenual subcallosal BA25 emotion depression',
    about: 'The front of the fold that curves around the corpus callosum. It has a role in both thinking and emotion {stevens11}.',
    works: 'One theory is that its upper part weighs the expected benefit of an effort against its cost, then sets how much control to apply {shenhav13}. The lower part has closer ties to emotion {stevens11}.',
    does: ['Decides when more effort is worth it {shenhav13}', 'Monitors how well you are doing {shenhav13}', 'Links emotion, attention and body responses {stevens11}'],
    health: 'The part below the front of the corpus callosum was found to be overactive in severe depression. In a first study of deep brain stimulation next to it, four of six patients had lasting relief {mayberg05}, and at least half of a later group of 28 still responded over years 2 to 8. That follow-up had no comparison group {crowell19}. In PTSD, parts of this area respond less than usual to emotional material {etkin07}.'
  },
  {
    id: 'pcc', group: 'Limbic system', name: 'Posterior cingulate cortex', latin: 'gyrus cinguli, pars posterior', also: 'PCC default mode network retrosplenial isthmus',
    about: 'The rear of the cingulate gyrus. It is highly connected and uses a lot of energy {leech14}.',
    works: 'It is a key node of the default network. It becomes more active when you remember your past, plan ahead or let your mind wander, and less active during demanding tasks. It may also help set how broad or narrow your attention is {leech14}.',
    does: ['Supports memories of your own life and planning {leech14}', 'Helps regulate the focus of attention {leech14}', 'Changes its activity with how alert you are {leech14}'],
    health: 'Abnormal activity here is reported in Alzheimer\u2019s disease, schizophrenia, autism, depression and ADHD {leech14}. There is still no agreement on its exact role {leech14}.'
  },
  {
    id: 'insula', group: 'Limbic system', name: 'Insula', latin: 'insula', also: 'insular cortex interoception feelings disgust taste',
    about: 'Cortex folded deep inside the groove between the temporal and frontal lobes {uddin17}.',
    works: 'It receives signals about the state of the body, such as heartbeat, warmth and pain. Towards the front, these are combined with emotion and context. This is one possible basis for how feelings arise {craig09}.',
    does: ['Senses the inside of the body {craig09}', 'Contributes to emotions, empathy and awareness of yourself {gogolla17}', 'Takes part in taste and other senses, and in decisions about risk {gogolla17}'],
    health: 'It responds more strongly than usual to negative emotional material in PTSD, social anxiety disorder and specific phobia {etkin07}. It is also active during cigarette craving {craig09}.'
  },
  {
    id: 'parahippocampal', group: 'Limbic system', name: 'Parahippocampal gyrus', latin: 'gyrus parahippocampalis', also: 'entorhinal cortex memory scenes places',
    about: 'A fold around the hippocampus on the underside of the brain. Its front part includes the entorhinal cortex {aminoff13}{khan14}.',
    works: 'The rear part links things that belong together, such as an object and the place where you usually see it {aminoff13}. The entorhinal cortex is the main gateway between the rest of the cortex and the hippocampus {squire11}.',
    does: ['Processes scenes, places and context {aminoff13}', 'Supports memory for events {aminoff13}{squire11}'],
    health: 'The outer part of the entorhinal cortex is affected before the symptoms of Alzheimer\u2019s disease appear, and the problem can spread from there to the parietal cortex {khan14}.'
  },
  {
    id: 'hippocampus', group: 'Limbic system', name: 'Hippocampus', latin: 'hippocampus', also: 'memory learning temporal lobe dentate',
    about: 'A curved structure deep in the temporal lobe. It is needed to form new lasting memories of facts and events {squire11}.',
    works: 'It binds the parts of an experience, which are stored across the cortex, into one memory. Over time, a memory comes to depend less on the hippocampus and more on the cortex {squire11}. It is a circuit of several subregions, and different diseases affect different ones {small11}.',
    does: ['Forms new memories of facts and events {squire11}', 'Helps you find your way and remember places {squire11}', 'Provides past experience that shapes the response to stress {ulrich09}'],
    health: 'Patient H.M. could no longer form such memories after surgery removed much of this region on both sides, yet he could still learn skills {squire11}. In a study of 1,728 people with major depression, the hippocampus was about 1.2% smaller on average, mainly in those with repeated episodes. That is a small group difference and cannot diagnose anyone {schmaal16}. It is also affected in Alzheimer\u2019s disease and schizophrenia {small11}.'
  },
  {
    id: 'amygdala', group: 'Limbic system', name: 'Amygdala', latin: 'corpus amygdaloideum', also: 'fear anxiety emotion threat',
    about: 'An almond-shaped group of nuclei in front of the hippocampus. It handles both threatening and rewarding events {janak15}.',
    works: 'It learns that a signal predicts something good or bad. Separate circuits inside it then lead to different actions, such as avoiding or approaching {janak15}. It drives the fast reactions of the body to threat. The conscious feeling of fear may depend more on the cortex {ledoux16}.',
    does: ['Learns what is dangerous and what is rewarding {janak15}', 'Triggers defensive behaviour and body responses {ledoux16}', 'Helps switch on the stress response {ulrich09}'],
    health: 'It reacts more strongly than usual in PTSD, social anxiety disorder and specific phobia {etkin07}. Because reactions and feelings may come from different systems, a treatment that calms one may not calm the other {ledoux16}.'
  },
  {
    id: 'olfactory', group: 'Limbic system', name: 'Olfactory areas', latin: 'bulbus olfactorius et cortex piriformis', also: 'olfactory bulb piriform smell odour',
    about: 'The olfactory bulb under the frontal lobe, and the piriform cortex behind it, which make sense of smells {gottfried10}.',
    works: 'A smell is usually a mix of many chemicals. The piriform cortex joins these into one pattern, called an odour object, so coffee smells like coffee even when the mix varies {gottfried10}.',
    does: ['Identifies and tells apart smells {gottfried10}', 'Keeps a smell recognisable when conditions change {gottfried10}'],
    health: 'About 90% of people with early Parkinson\u2019s disease have a weaker sense of smell, sometimes years before movement problems start. It is also reduced in Alzheimer\u2019s disease {doty12}.'
  },
  // Basal ganglia
  {
    id: 'caudate', group: 'Basal ganglia', name: 'Caudate nucleus', latin: 'nucleus caudatus', also: 'striatum OCD goal-directed',
    about: 'A C-shaped nucleus, and the part of the striatum most tied to thinking {haber16}{grahn08}.',
    works: 'It receives input from the prefrontal cortex {haber16}. It helps by activating the right plan of action and choosing sub-goals, based on how well actions turned out {grahn08}.',
    does: ['Supports goal-directed action {grahn08}', 'Learns from the outcomes of actions {grahn08}', 'Works with the prefrontal cortex on cognitive tasks {haber16}'],
    health: 'Circuits between the frontal cortex and the striatum are involved in obsessive-compulsive disorder. Compulsions may partly reflect lost control over habits {burguiere15}. In schizophrenia, dopamine changes are largest in the upper striatum, which includes the caudate {mccutcheon19}.'
  },
  {
    id: 'putamen', group: 'Basal ganglia', name: 'Putamen', latin: 'putamen', also: 'striatum habit movement Parkinson',
    about: 'A rounded nucleus at the outer side of the basal ganglia, and the part of the striatum most tied to movement {haber16}.',
    works: 'It gets input from the motor areas of the cortex {haber16}. With repetition, control of an action moves from goal-directed circuits to habit circuits, which include the rear putamen {yin06}{redgrave10}.',
    does: ['Helps control movement {haber16}', 'Stores and runs habits {yin06}{redgrave10}'],
    health: 'In Parkinson\u2019s disease, dopamine is lost mostly in the rear putamen. People may then need conscious effort for movements that used to be automatic {redgrave10}.'
  },
  {
    id: 'accumbens', group: 'Basal ganglia', name: 'Nucleus accumbens', latin: 'nucleus accumbens', also: 'ventral striatum reward addiction motivation pleasure',
    about: 'The lower front part of the striatum. It is often called a reward centre, but its main job seems to be helping to choose and energise actions {floresco15}.',
    works: 'It brings together signals from the frontal and temporal lobes about goals, memories and emotions. It matters most when the best choice is unclear or there are distractions {floresco15}. Dopamine reaches it from the ventral tegmental area {haber10}.',
    does: ['Moves you towards things that matter {floresco15}', 'Holds back actions that would not help {floresco15}', 'Responds to rewards as part of the reward circuit {haber10}'],
    health: 'In addiction, the reward circuit becomes less sensitive to ordinary rewards and more reactive to drug cues and stress {volkow16}. Changes in the pathway from the ventral tegmental area are linked to anhedonia, the loss of pleasure seen in depression {russo13}.'
  },
  {
    id: 'pallidum', group: 'Basal ganglia', name: 'Globus pallidus', latin: 'globus pallidus', also: 'pallidum external internal segment dystonia',
    about: 'A pale nucleus just inside the putamen, with an external and an internal segment {gittis14}{hamani04}.',
    works: 'It exchanges signals with the subthalamic nucleus {hamani04}. The external segment was long seen as a simple step in a circuit that suppresses movement. It is now known to have several cell types with different roles {gittis14}.',
    does: ['Helps regulate movement {gittis14}', 'Contributes to behaviour beyond movement {gittis14}'],
    health: 'Deep brain stimulation of the internal segment improved severe generalised dystonia, which causes uncontrolled muscle contractions. Movement scores fell from about 46 to 21 in a year {vidailhet05}.'
  },
  {
    id: 'subthalamic', group: 'Basal ganglia', name: 'Subthalamic nucleus', latin: 'nucleus subthalamicus', also: 'STN deep brain stimulation Parkinson OCD',
    about: 'A small lens-shaped nucleus below the thalamus that shapes the output of the basal ganglia {hamani04}.',
    works: 'Its cells use glutamate, so they excite their targets. It receives input from the cortex, the thalamus and the external globus pallidus, and sends signals to both segments of the pallidus and to the substantia nigra {hamani04}.',
    does: ['Regulates the output of the basal ganglia {hamani04}', 'Helps keep unwanted movements in check {hamani04}'],
    health: 'Damage can cause ballism, which is sudden flinging movements on the opposite side of the body. Stimulating it relieves the main movement symptoms of Parkinson\u2019s disease {hamani04}. In a trial of 16 people with severe obsessive-compulsive disorder, stimulation reduced symptoms but had a substantial risk of serious side effects {mallet08}.'
  },
  {
    id: 'claustrum', group: 'Basal ganglia', name: 'Claustrum', latin: 'claustrum', also: 'consciousness attention',
    about: 'A thin sheet of cells between the insula and the putamen. Its function is still uncertain {crick05}{jackson20}.',
    works: 'It receives input from almost all of the cortex and sends signals back to almost all of it {crick05}. Work in rodents shows close ties to frontal and limbic areas {jackson20}.',
    does: ['May take part in attention, based on animal studies {jackson20}', 'Was proposed to help join perceptions into one experience, which remains a hypothesis {crick05}'],
    health: 'It is small and thin, which makes it hard to study in people, so its part in mental illness is not established {jackson20}.'
  },
  // Basal forebrain and diencephalon
  {
    id: 'basal-forebrain', group: 'Basal forebrain', name: 'Basal forebrain', latin: 'nucleus basalis et septum', also: 'nucleus basalis of Meynert septal nuclei acetylcholine Alzheimer',
    about: 'A set of cell groups at the base of the front of the brain. It supplies the cortex and hippocampus with acetylcholine {ballinger16}{hampel18}.',
    works: 'Its cells send long, branching fibres to the cortex and limbic areas. The acetylcholine they release changes how strongly circuits respond, which supports attention and memory {ballinger16}{picciotto12}.',
    does: ['Supports attention {ballinger16}{picciotto12}', 'Supports memory {ballinger16}', 'Helps the cortex adapt to what is happening {picciotto12}'],
    health: 'These cells degenerate in Alzheimer\u2019s disease, which leaves the cortex short of acetylcholine. Several Alzheimer\u2019s medicines aim to make up for part of this loss {hampel18}{birks18}.'
  },
  {
    id: 'thalamus', group: 'Diencephalon', name: 'Thalamus', latin: 'thalamus', also: 'relay sensory cortex hub',
    about: 'A pair of egg-shaped groups of nuclei in the centre of the brain, connected with almost the whole cortex {hwang17}.',
    works: 'Some nuclei pass sensory signals to the cortex. Others connect cortical areas with each other and adjust their activity during attention and decisions {halassa19}. Most of its parts can combine information from several networks, so it acts as a hub {hwang17}.',
    does: ['Passes sensory signals to the cortex {halassa19}', 'Regulates cortical activity during attention and control {halassa19}', 'Connects different brain networks {hwang17}'],
    health: 'Small injuries here can disturb networks across the whole cortex {hwang17}. In schizophrenia, and to some degree in bipolar disorder, it is less connected with prefrontal networks and more connected with sensory and motor areas {anticevic14}.'
  },
  {
    id: 'hypothalamus', group: 'Diencephalon', name: 'Hypothalamus', latin: 'hypothalamus', also: 'hormones hunger sleep stress tuberomammillary histamine mammillary body',
    about: 'A small region under the thalamus that keeps the body in balance {saper14}.',
    works: 'It compares signals about temperature, energy and fluids with what the body needs, then acts through hormones, the autonomic nerves and behaviour {saper14}. Under stress, it starts the hormone chain that ends with cortisol {ulrich09}.',
    does: ['Regulates hunger, thirst and body temperature {saper14}', 'Controls sleep and daily rhythms {saper14}', 'Starts the hormonal stress response {ulrich09}', 'Makes the histamine of the brain, in the tuberomammillary nucleus {haas08}'],
    health: 'Limbic areas for memory and reward feed into its stress circuits, which is how past experience shapes stress {ulrich09}. Changes in its histamine cells are reported in narcolepsy and several other brain disorders {shan15}.'
  },
  {
    id: 'pineal', group: 'Diencephalon', name: 'Pineal gland', latin: 'glandula pinealis', also: 'melatonin sleep circadian',
    about: 'A tiny gland near the centre of the brain that releases melatonin at night {claustrat05}.',
    works: 'The body clock in the hypothalamus sets its rhythm. Light resets this rhythm and can also stop melatonin at once {claustrat05}.',
    does: ['Tells the body that it is night {claustrat05}', 'Helps keep sleep and body temperature in rhythm {claustrat05}'],
    health: 'Melatonin release can be disturbed in many conditions. Most of what is known about its effects in people comes from correlations, so cause and effect are often unclear {claustrat05}.'
  },
  // Brainstem
  {
    id: 'midbrain', group: 'Brainstem', name: 'Midbrain', latin: 'mesencephalon', also: 'cerebral peduncle crus cerebri tegmentum brainstem',
    about: 'The short upper part of the brainstem. It holds the main dopamine cell groups {bjorklund07}, the red nucleus {basile21} and the colliculi {basso17}{gruters12}.',
    works: 'Thick bundles at its front carry signals down from the cortex, among them the corticospinal fibres for movement {lemon08}. The nuclei behind them deal with reward, movement, eye movements and hearing {morales17}{basile21}{basso17}{gruters12}.',
    does: ['Carries movement signals from the cortex to the spinal cord {lemon08}', 'Supplies dopamine to the forebrain {bjorklund07}', 'Helps turn the eyes and attention to a target {basso17}'],
    health: 'Its dopamine cells matter in Parkinson\u2019s disease {redgrave10}, addiction {volkow16} and the loss of pleasure in depression {russo13}.'
  },
  {
    id: 'midbrain-da', group: 'Brainstem', name: 'Substantia nigra and ventral tegmental area', latin: 'substantia nigra et area tegmentalis ventralis', also: 'VTA dopamine midbrain Parkinson reward',
    about: 'Neighbouring cell groups in the midbrain that hold most of the dopamine cells of the brain {bjorklund07}{morales17}.',
    works: 'The substantia nigra mainly supplies the upper striatum, and the ventral tegmental area mainly supplies the nucleus accumbens and prefrontal cortex {bjorklund07}{haber10}. Most dopamine cells fire more when a reward is better than expected, and less when it is worse {schultz16}. Some cells also release GABA or glutamate {morales17}.',
    does: ['Teaches the brain what leads to reward {schultz16}', 'Drives motivation and goal-directed behaviour {morales17}', 'Supports movement through the striatum {redgrave10}'],
    health: 'Loss of dopamine cells in the substantia nigra causes the movement symptoms of Parkinson\u2019s disease {redgrave10}. Addictive drugs produce an exaggerated version of the reward signal {schultz16}.',
    marker: 'The ventral tegmental area is not in the 3D atlas. It is drawn as a simple shape between the two substantiae nigrae, so its size and place are approximate.'
  },
  {
    id: 'red-nucleus', group: 'Brainstem', name: 'Red nucleus', latin: 'nucleus ruber', also: 'midbrain rubrospinal movement',
    about: 'A large round nucleus in the front of the midbrain {basile21}.',
    works: 'It has an older part connected with the spinal cord, and a newer part connected with the cerebellum through the lower brainstem. The newer part is much larger in humans {basile21}.',
    does: ['Takes part in movement {basile21}', 'May have roles beyond movement, though little is known in humans {basile21}'],
    health: 'It differs a lot between humans and other animals, so results from animals do not transfer easily {basile21}.'
  },
  {
    id: 'superior-colliculus', group: 'Brainstem', name: 'Superior colliculus', latin: 'colliculus superior', also: 'tectum eye movements saccade attention midbrain',
    about: 'A layered bump on the back of the midbrain that turns you towards things of interest {basso17}.',
    works: 'It helps select a target and moves the eyes to it. It also takes part in attention and in choosing between options, even without an eye movement {basso17}.',
    does: ['Directs quick eye movements {basso17}', 'Helps shift attention {basso17}', 'Contributes to simple decisions {basso17}'],
    health: 'Most of what is known comes from monkeys, birds and mice, so its role in human mental health is still unclear {basso17}.'
  },
  {
    id: 'inferior-colliculus', group: 'Brainstem', name: 'Inferior colliculus', latin: 'colliculus inferior', also: 'hearing auditory tectum midbrain sound',
    about: 'A bump below the superior colliculus, and a major station for hearing {gruters12}.',
    works: 'It lies midway on the hearing pathway and handles signals going both up to the cortex and back down. It also receives information about vision, eye position and touch, which can change how it responds to sound {gruters12}.',
    does: ['Processes sound {gruters12}', 'May help you locate sounds and notice important ones {gruters12}', 'May help tell outside sounds from those you make {gruters12}'],
    health: 'The cited review covers normal function. It does not establish a role in psychiatric conditions {gruters12}.'
  },
  {
    id: 'pons', group: 'Brainstem', name: 'Pons', latin: 'pons', also: 'pontine nuclei brainstem cerebellum bridge',
    about: 'The rounded middle part of the brainstem. Its front half links the cerebral cortex with the cerebellum {schwarz99}.',
    works: 'The pontine nuclei receive a very large pathway from the cortex and pass it on in a form that the cerebellum can use {schwarz99}. The rear part holds other cell groups, among them the locus ceruleus {schwarz15} and several raphe nuclei {hornung03}.',
    does: ['Connects the cortex with the cerebellum {schwarz99}', 'Supports skilled movement through this link {schwarz99}'],
    health: 'Its rear part contains the sources of most of the norepinephrine {schwarz15} and part of the serotonin {hornung03} of the brain. Both systems are targets of common psychiatric medicines {moret11}.'
  },
  {
    id: 'locus-ceruleus', group: 'Brainstem', name: 'Locus ceruleus', latin: 'locus caeruleus', also: 'locus coeruleus norepinephrine noradrenaline blue spot arousal',
    about: 'A tiny pair of nuclei in the rear of the pons, also spelled coeruleus. The name means blue spot. It supplies most of the norepinephrine in the brain {schwarz15}{poe20}.',
    works: 'Its cells fire in short bursts when something relevant happens, which helps you act on it. A steady, higher level of firing goes with losing interest in the task and looking for something else {astonjones05}.',
    does: ['Regulates waking and alertness {berridge03}', 'Sharpens the response to important signals {berridge03}', 'Helps balance staying on a task and exploring {astonjones05}'],
    health: 'In PTSD, it responds more strongly to sudden loud sounds {naegeli18}. It is often the first place where Alzheimer-related changes appear {mather16}.',
    marker: 'This nucleus is not in the 3D atlas. It is drawn as a simple shape beside the fourth ventricle in the upper pons, where MRI finds it {keren09}. Its size and place are approximate.'
  },
  {
    id: 'raphe', group: 'Brainstem', name: 'Raphe nuclei', latin: 'nuclei raphes', also: 'serotonin 5-HT dorsal median raphe',
    about: 'A chain of nuclei along the midline of the brainstem. They hold most of the serotonin cells of the brain {hornung03}{charnay10}.',
    works: 'The upper group sends fibres mainly to the forebrain. The lower group sends fibres to the brainstem and spinal cord {hornung03}. Serotonin cells are not all alike. They form several subsystems with different connections {okaty19}.',
    does: ['Supplies serotonin to almost every brain region {charnay10}', 'Adjusts many functions instead of controlling a single one {charnay10}{okaty19}'],
    health: 'Problems in the serotonin system are thought to be involved in several psychiatric disorders {charnay10}. How it relates to depression is debated {moncrieff23}{jauhar23}.',
    marker: 'These nuclei are not in the 3D atlas. They are drawn as simple shapes along the midline {hornung03}, so their size and place are approximate.'
  },
  {
    id: 'medulla', group: 'Brainstem', name: 'Medulla oblongata', latin: 'medulla oblongata', also: 'brainstem breathing blood pressure heart',
    about: 'The lowest part of the brainstem, which continues into the spinal cord. It keeps vital functions going {delnegro18}{guyenet06}.',
    works: 'A small network called the preB\u00f6tzinger complex creates the rhythm for breathing in {delnegro18}. Other cells set the activity of the nerves that control the heart and blood vessels {guyenet06}.',
    does: ['Generates the breathing rhythm {delnegro18}', 'Helps control blood pressure {guyenet06}'],
    health: 'The breathing network both influences emotion and thinking and is influenced by them {delnegro18}.'
  },
  // Cerebellum
  {
    id: 'cerebellum', group: 'Cerebellum', name: 'Cerebellum', latin: 'cerebellum', also: 'balance coordination movement vermis',
    about: 'The folded structure under the back of the brain. It coordinates movement, and most of it is connected with cortical areas for thinking {buckner13}.',
    works: 'One theory is that it does the same thing for thought and emotion as for movement: it keeps them smooth and suited to the situation, without your awareness {schmahmann19}. Front areas handle movement, and rear areas handle thinking and emotion {schmahmann19}.',
    does: ['Coordinates movement, speech and eye movements {schmahmann19}', 'Contributes to language, attention and other thinking {buckner13}', 'Helps regulate emotion {schmahmann19}'],
    health: 'Damage to the front part causes clumsy, poorly aimed movements {schmahmann19}. Damage to the rear part can cause problems with planning, language and emotion, known as the cerebellar cognitive affective syndrome {schmahmann19}.'
  },
  // White matter
  {
    id: 'corpus-callosum', group: 'White matter', name: 'Corpus callosum', latin: 'corpus callosum', also: 'split brain hemispheres commissure',
    about: 'A thick band of nerve fibres that joins the two halves of the brain {paul07}.',
    works: 'It lets each half share what it has processed. This may have allowed each side to specialise without the brain losing abilities {gazzaniga00}.',
    does: ['Passes information between the hemispheres {gazzaniga00}', 'Supports complex thinking and social skills {paul07}'],
    health: 'About 1 in 4,000 people are born without it. They can have difficulties with social and emotional skills and with complex reasoning {paul07}. After surgery that cuts it, each half can work without knowing what the other has seen {gazzaniga00}.'
  },
  {
    id: 'fornix', group: 'White matter', name: 'Fornix', latin: 'fornix', also: 'memory Papez hippocampus tract',
    about: 'An arched bundle of fibres that connects parts of the limbic system, including the hippocampus {senova20}.',
    works: 'It is part of the Papez circuit, a loop that is critical for forming memories {thomas11}.',
    does: ['Supports forming new memories {thomas11}', 'Is believed to support recalling events {senova20}'],
    health: 'Damage can cause anterograde amnesia, in which new memories are not formed {thomas11}. Stimulating it is being studied for memory loss in Alzheimer\u2019s disease and is not an established treatment {senova20}.'
  }
]

export const regionOf = (id: string | null): Region | undefined => REGIONS.find((r) => r.id === id)

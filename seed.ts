import type { WorkspaceState } from '../types';

function isoDateDaysFromNow(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoDateTimeDaysFromNow(daysAhead: number, hours = 18, minutes = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hours, minutes, 0, 0);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

export const SEED_LECTURE_IDS = new Set([
  'lec-comp301',
  'lec-neur210',
  'lec-math240',
  'lec-desn180',
]);

export const SEED_DECK_IDS = new Set([
  'deck-raft-slides',
  'deck-memory-slides',
]);

export const SEED_EVENT_IDS = new Set([
  'evt-midterm-comp',
  'evt-lab-deadline',
  'evt-study-neur',
]);

export function createSeedWorkspace(): WorkspaceState {
  return {
    lectures: [
      {
        id: 'lec-comp301',
        courseCode: 'COMP 301',
        title: 'Distributed Systems & Consensus',
        lecturer: 'Dr. Elena Vance',
        location: 'Turing Hall 204',
        days: ['Mon', 'Wed'],
        startTime: '09:30',
        endTime: '11:00',
        accentColor: '#38BDF8',
        reminderMinutes: 15,
        reminderEnabled: true,
        notes: 'Focus on Raft leader election and log replication invariants.',
      },
      {
        id: 'lec-neur210',
        courseCode: 'NEUR 210',
        title: 'Cognitive Neuroscience',
        lecturer: 'Prof. Marcus Thorne',
        location: 'BioMed West 112',
        days: ['Tue', 'Thu'],
        startTime: '11:00',
        endTime: '12:30',
        accentColor: '#10B981',
        reminderMinutes: 15,
        reminderEnabled: true,
        notes: 'Working memory consolidation and hippocampal replay mechanisms.',
      },
      {
        id: 'lec-math240',
        courseCode: 'MATH 240',
        title: 'Linear Optimization',
        lecturer: 'Dr. Priya Nair',
        location: 'Euler Center 308',
        days: ['Mon', 'Fri'],
        startTime: '14:00',
        endTime: '15:30',
        accentColor: '#F59E0B',
        reminderMinutes: 30,
        reminderEnabled: true,
        notes: 'Simplex pivoting and dual theorem formulation.',
      },
      {
        id: 'lec-desn180',
        courseCode: 'DESN 180',
        title: 'Information Systems & Typography',
        lecturer: 'Claire Lindqvist',
        location: 'Studio North 4B',
        days: ['Wed'],
        startTime: '15:30',
        endTime: '17:30',
        accentColor: '#A78BFA',
        reminderMinutes: 10,
        reminderEnabled: true,
        notes: 'Modular type scales and high-legibility dark surfaces.',
      },
    ],
    decks: [
      {
        id: 'deck-raft-slides',
        title: 'Week 4 Slides: Raft Consensus & Leader Election',
        courseCode: 'COMP 301',
        lectureId: 'lec-comp301',
        sourceFileName: 'COMP301_Week04_Raft_Slides.pdf',
        summary:
          'Covers how Raft decomposes consensus into leader election, log replication, and safety guarantees using monotonic term numbers and randomized election timeouts.',
        createdAt: new Date(Date.now() - 5 * 86400_000).toISOString(),
        deadline: isoDateTimeDaysFromNow(2, 20, 0),
        reminderEnabled: true,
        reminderMinutes: 60,
        cards: [
          {
            id: 'card-1',
            topic: 'Leader Election',
            question: 'Why does Raft randomize election timeouts across follower nodes?',
            options: [
              'To prevent split votes where multiple candidates repeatedly tie',
              'To reduce network bandwidth during heartbeat broadcasts',
              'To encrypt AppendEntries RPC payloads',
              'To allow multiple simultaneous leaders per term',
            ],
            correctIndex: 0,
            hint: 'Think about what happens if two followers time out at the exact same millisecond.',
            explanation:
              'Randomized election timeouts (typically 150–300ms) make it highly likely that one follower times out first and secures a majority before others become candidates.',
            mastered: true,
          },
          {
            id: 'card-2',
            topic: 'Term Invariants',
            question: 'What does a Raft server do immediately if it receives an RPC with a higher term number than its own?',
            options: [
              'Rejects the RPC and increments its own commitIndex',
              'Updates its currentTerm and reverts to Follower state',
              'Starts a new election in the next term',
              'Forwards the message to the client',
            ],
            correctIndex: 1,
            hint: 'Higher term numbers act as a logical clock indicating stale leadership.',
            explanation:
              'Any candidate or leader that discovers its term is out of date immediately updates currentTerm and transitions to Follower.',
            mastered: true,
          },
          {
            id: 'card-3',
            topic: 'Log Replication',
            question: 'When is a log entry considered safely committed in Raft?',
            options: [
              'As soon as the leader writes it to local disk',
              'Once it is replicated on a majority of servers in the current term',
              'Immediately after the client sends the command',
              'When all follower nodes acknowledge zero pending heartbeats',
            ],
            correctIndex: 1,
            hint: 'Quorum intersection guarantees durability across leader changes.',
            explanation:
              'A leader commits an entry from its current term once it has been stored on a majority of servers, ensuring any future leader elected by majority will possess it.',
            mastered: false,
          },
          {
            id: 'card-4',
            topic: 'Safety Guarantee',
            question: 'How does Raft ensure a newly elected leader contains all previously committed entries?',
            options: [
              'Followers copy missing entries from the new leader during election',
              'Voters deny RequestVote if the candidate log is less up-to-date than their own',
              'Clients re-submit all historical operations after every election',
              'The cluster pauses writes for 60 seconds during elections',
            ],
            correctIndex: 1,
            hint: 'Check the election restriction rule in RequestVote.',
            explanation:
              'Because both a commit quorum and an election quorum require a majority, at least one voter holds every committed entry and refuses to vote for a candidate with an older log.',
            mastered: false,
          },
        ],
        attempts: [
          {
            id: 'att-1',
            deckId: 'deck-raft-slides',
            completedAt: new Date(Date.now() - 4 * 86400_000).toISOString(),
            score: 2,
            total: 4,
            percentage: 50,
            durationSeconds: 74,
          },
          {
            id: 'att-2',
            deckId: 'deck-raft-slides',
            completedAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
            score: 3,
            total: 4,
            percentage: 75,
            durationSeconds: 52,
          },
        ],
      },
      {
        id: 'deck-memory-slides',
        title: 'Lecture 6 Slides: Hippocampal Consolidation',
        courseCode: 'NEUR 210',
        lectureId: 'lec-neur210',
        sourceFileName: 'NEUR210_L06_Memory_Consolidation.pdf',
        summary:
          'Examines systems consolidation from hippocampal indexing to distributed neocortical networks during slow-wave sleep sharp-wave ripples.',
        createdAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
        deadline: isoDateTimeDaysFromNow(4, 17, 0),
        reminderEnabled: true,
        reminderMinutes: 30,
        cards: [
          {
            id: 'card-n1',
            topic: 'Sleep Oscillations',
            question: 'Which hippocampal oscillation event coordinates memory replay with neocortical slow oscillations during NREM sleep?',
            options: [
              'Sharp-wave ripples (SWRs)',
              'Alpha desynchronization',
              'Beta motor bursts',
              'Gamma visual gating',
            ],
            correctIndex: 0,
            hint: 'High-frequency (150–250 Hz) bursts originating in CA3/CA1.',
            explanation:
              'Hippocampal sharp-wave ripples compress waking neural firing sequences and couple with thalamocortical spindles to strengthen cortical traces.',
            mastered: true,
          },
          {
            id: 'card-n2',
            topic: 'Clinical Evidence',
            question: 'Why are remote childhood memories typically preserved after selective bilateral hippocampal damage?',
            options: [
              'They are stored exclusively in the cerebellum',
              'Systems consolidation has gradually stabilized them across neocortical networks',
              'Remote memories do not rely on synaptic plasticity',
              'The amygdala takes over episodic recall permanently',
            ],
            correctIndex: 1,
            hint: 'Recall the temporal gradient of retrograde amnesia (Ribot’s Law).',
            explanation:
              'Over time, repeated reactivation links cortical ensembles directly so retrieval no longer depends on the hippocampal index.',
            mastered: false,
          },
          {
            id: 'card-n3',
            topic: 'Synaptic Mechanism',
            question: 'Long-term potentiation (LTP) in CA1 pyramidal neurons classically requires activation of which glutamate receptor?',
            options: [
              'GABA-A receptor',
              'NMDA receptor acting as a coincidence detector',
              'Muscarinic acetylcholine receptor',
              'Glycine ionotropic channel',
            ],
            correctIndex: 1,
            hint: 'Requires both presynaptic glutamate and postsynaptic depolarization to expel Mg2+.',
            explanation:
              'Calcium influx through unblocked NMDA receptors triggers CaMKII signaling and AMPA receptor insertion, strengthening the synapse.',
            mastered: true,
          },
        ],
        attempts: [
          {
            id: 'att-3',
            deckId: 'deck-memory-slides',
            completedAt: new Date(Date.now() - 1 * 86400_000).toISOString(),
            score: 3,
            total: 3,
            percentage: 100,
            durationSeconds: 38,
          },
        ],
      },
    ],
    events: [
      {
        id: 'evt-midterm-comp',
        title: 'COMP 301 Distributed Systems Midterm',
        category: 'Exam',
        date: isoDateDaysFromNow(5),
        startTime: '10:00',
        durationMinutes: 90,
        location: 'Main Examination Hall B',
        notes: 'Covers Lamport clocks, vector clocks, and Raft consensus.',
        reminderEnabled: true,
        reminderMinutes: 60,
        lectureId: 'lec-comp301',
      },
      {
        id: 'evt-lab-deadline',
        title: 'Simplex Solver Problem Set Due',
        category: 'Assignment',
        date: isoDateDaysFromNow(1),
        startTime: '17:00',
        durationMinutes: 30,
        location: 'Course Portal Submission',
        notes: 'Upload PDF derivations and benchmark CSV.',
        reminderEnabled: true,
        reminderMinutes: 30,
        lectureId: 'lec-math240',
      },
      {
        id: 'evt-study-neur',
        title: 'Neurobiology Flashcard Study Group',
        category: 'Study Group',
        date: isoDateDaysFromNow(2),
        startTime: '14:30',
        durationMinutes: 60,
        location: 'Science Library Room 3C',
        notes: 'Review Week 5 & 6 slide decks together.',
        reminderEnabled: true,
        reminderMinutes: 15,
        lectureId: 'lec-neur210',
      },
    ],
    settings: {
      theme: 'dark',
      fontScale: 'standard',
      reduceMotion: false,
      defaultCalendarProvider: 'outlook_live',
      showWeekends: false,
      adminContactEmail: 'kingseniot45@gmail.com',
      adminContactPhone: '+233539544764',
      notifications: {
        browserNotifications: false,
        soundEnabled: true,
        soundTone: 'chime',
        defaultLeadMinutes: 15,
        quietHoursEnabled: false,
        quietStart: '23:00',
        quietEnd: '07:00',
      },
      privacy: {
        localOnlyMode: false,
        autoPurgeRawSlides: true,
        aiProcessingConsent: true,
        maskCalendarTitles: false,
        anonymousFeedback: false,
      },
    },
    feedback: [
      {
        id: 'FB-1042',
        category: 'Calendar Sync',
        priority: 'Normal',
        subject: 'Outlook 365 deep-link timezone verification',
        message: 'Verified recurring weekly lecture exports open cleanly in Outlook Web with 15-minute VALARM triggers.',
        contactEmail: 'student@lectura.edu',
        anonymous: false,
        createdAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
        status: 'Acknowledged',
      },
    ],
  };
}

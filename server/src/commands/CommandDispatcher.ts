import { AddBoardCommand, type AddBoardPayload } from './AddBoardCommand.js';
import { AddTermCommand, type AddTermPayload } from './AddTermCommand.js';
import { BuildFunctionCommand, type BuildFunctionCommandPayload } from './BuildFunctionCommand.js';
import { AttackHpCommand, type AttackHpPayload } from './AttackHpCommand.js';
import { CompositionCommand, type CompositionPayload } from './CompositionCommand.js';
import { ContinuityCommand, type ContinuityPayload } from './ContinuityCommand.js';
import { DrawCommand, type DrawPayload } from './DrawCommand.js';
import { DerivativeCommand, type DerivativePayload } from './DerivativeCommand.js';
import { EigenvalueCommand, type EigenvaluePayload } from './EigenvalueCommand.js';
import { InverseCommand, type InversePayload } from './InverseCommand.js';
import { LinearSystemCommand, type LinearSystemPayload } from './LinearSystemCommand.js';
import { RankCommand, type RankPayload } from './RankCommand.js';
import { EvalCommand, type EvalPayload } from './EvalCommand.js';
import { ForceEvalCommand, type ForceEvalPayload } from './ForceEvalCommand.js';
import { IntegralCommand, type IntegralPayload } from './IntegralCommand.js';
import { DefiniteIntegralCommand, type DefiniteIntegralPayload } from './DefiniteIntegralCommand.js';
import { IntegrableCommand, type IntegrablePayload } from './IntegrableCommand.js';
import { LimitCommand, type LimitPayload } from './LimitCommand.js';
import { MatrixCommand, type MatrixPayload } from './MatrixCommand.js';
import { ModularCommand, type ModularPayload } from './ModularCommand.js';
import { NtTheoremCommand, type NtTheoremPayload } from './NtTheoremCommand.js';
import { TransformCommand, type TransformPayload } from './TransformCommand.js';
import { TheoremArtifactCommand, type TheoremArtifactPayload } from './TheoremArtifactCommand.js';
import { TheoremMartialCommand } from './TheoremMartialCommand.js';
import { TrapCommand, type TrapPayload } from './TrapCommand.js';
import { VectorCommand, type VectorPayload } from './VectorCommand.js';
import { PlayDefenseCommand, type PlayDefensePayload } from './PlayDefenseCommand.js';
import type { CommandContext, CommandResult, CommandState, GameCommand } from './base.js';

export type CommandIntent =
  | { intent: 'add-term'; payload: AddTermPayload }
  | { intent: 'attack-hp'; payload: AttackHpPayload }
  | { intent: 'trap'; payload: TrapPayload }
  | { intent: 'theorem-martial'; payload: AttackHpPayload }
  | { intent: 'theorem-artifact'; payload: TheoremArtifactPayload }
  | { intent: 'add-board'; payload: AddBoardPayload }
  | { intent: 'composition'; payload: CompositionPayload }
  | { intent: 'continuity'; payload: ContinuityPayload }
  | { intent: 'force-eval'; payload: ForceEvalPayload }
  | { intent: 'eval'; payload: EvalPayload }
  | { intent: 'draw'; payload: DrawPayload }
  | { intent: 'derivative'; payload: DerivativePayload }
  | { intent: 'integral'; payload: IntegralPayload }
  | { intent: 'definite-integral'; payload: DefiniteIntegralPayload }
  | { intent: 'integrable'; payload: IntegrablePayload }
  | { intent: 'limit'; payload: LimitPayload }
  | { intent: 'modular'; payload: ModularPayload }
  | { intent: 'nt-theorem'; payload: NtTheoremPayload }
  | { intent: 'vector'; payload: VectorPayload }
  | { intent: 'matrix'; payload: MatrixPayload }
  | { intent: 'transform'; payload: TransformPayload }
  | { intent: 'eigenvalue'; payload: EigenvaluePayload }
  | { intent: 'inverse'; payload: InversePayload }
  | { intent: 'linear-system'; payload: LinearSystemPayload }
  | { intent: 'rank'; payload: RankPayload }
  | { intent: 'build-function'; payload: BuildFunctionCommandPayload }
  | { intent: 'play-defense'; payload: PlayDefensePayload };

export class CommandDispatcher {
  dispatch(state: CommandState, context: CommandContext | undefined, intent: CommandIntent): CommandResult | Promise<CommandResult> {
    const command = this.create(intent) as GameCommand<unknown>;
    command.state = state;
    command.roomRef = context;
    return command.execute(intent.payload);
  }

  private create(intent: CommandIntent): GameCommand<unknown> {
    switch (intent.intent) {
      case 'add-term': return new AddTermCommand() as GameCommand<unknown>;
      case 'attack-hp': return new AttackHpCommand() as GameCommand<unknown>;
      case 'trap': return new TrapCommand() as GameCommand<unknown>;
      case 'theorem-martial': return new TheoremMartialCommand() as GameCommand<unknown>;
      case 'theorem-artifact': return new TheoremArtifactCommand() as GameCommand<unknown>;
      case 'add-board': return new AddBoardCommand() as GameCommand<unknown>;
      case 'composition': return new CompositionCommand() as GameCommand<unknown>;
      case 'continuity': return new ContinuityCommand() as GameCommand<unknown>;
      case 'force-eval': return new ForceEvalCommand() as GameCommand<unknown>;
      case 'eval': return new EvalCommand() as GameCommand<unknown>;
      case 'draw': return new DrawCommand() as GameCommand<unknown>;
      case 'derivative': return new DerivativeCommand() as GameCommand<unknown>;
      case 'integral': return new IntegralCommand() as GameCommand<unknown>;
      case 'definite-integral': return new DefiniteIntegralCommand() as GameCommand<unknown>;
      case 'integrable': return new IntegrableCommand() as GameCommand<unknown>;
      case 'limit': return new LimitCommand() as GameCommand<unknown>;
      case 'modular': return new ModularCommand() as GameCommand<unknown>;
      case 'nt-theorem': return new NtTheoremCommand() as GameCommand<unknown>;
      case 'vector': return new VectorCommand() as GameCommand<unknown>;
      case 'matrix': return new MatrixCommand() as GameCommand<unknown>;
      case 'transform': return new TransformCommand() as GameCommand<unknown>;
      case 'eigenvalue': return new EigenvalueCommand() as GameCommand<unknown>;
      case 'inverse': return new InverseCommand() as GameCommand<unknown>;
      case 'linear-system': return new LinearSystemCommand() as GameCommand<unknown>;
      case 'rank': return new RankCommand() as GameCommand<unknown>;
      case 'build-function': return new BuildFunctionCommand() as GameCommand<unknown>;
      case 'play-defense': return new PlayDefenseCommand() as GameCommand<unknown>;
    }
  }
}

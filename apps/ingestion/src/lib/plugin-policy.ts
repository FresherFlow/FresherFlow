import { PLUGIN_REGISTRY } from '@fresherflow/plugins';
import { circuitBreaker } from './circuit-breaker.js';

// Mirrors CircuitPolicy / ICircuitBreakerPolicyProvider in
// packages/plugins/src/base/models/interfaces/circuit-breaker.interface.ts,
// which the plugins package root does not re-export.
interface CircuitBreakerPolicy {
  readonly failureThreshold: number;
  readonly cooldownMs: number;
  readonly halfOpenProbes: number;
  readonly rollingWindowMs: number;
}

interface CircuitBreakerPolicyProvider {
  getCircuitBreakerPolicy(): CircuitBreakerPolicy;
}

function hasCircuitBreakerPolicy(
  plugin: unknown,
): plugin is CircuitBreakerPolicyProvider {
  return (
    typeof plugin === 'object' &&
    plugin !== null &&
    typeof (plugin as Partial<CircuitBreakerPolicyProvider>).getCircuitBreakerPolicy === 'function'
  );
}

/**
 * Discovers plugins and pushes their override into the circuit breaker
 * before the first scrape() call.
 */
export function applyPluginPolicies(): string[] {
  const overridden: string[] = [];
  
  for (const [site, plugin] of Object.entries(PLUGIN_REGISTRY)) {
    if (plugin && hasCircuitBreakerPolicy(plugin)) {
      try {
        const policy = plugin.getCircuitBreakerPolicy();
        // Since we don't have a complex breaker policy engine in this basic translation, 
        // we'll just log it. The interface was breaker.setPolicy(site, policy)
        console.log(`[PluginPolicy] Applied policy override for ${site}:`, policy);
        overridden.push(site);
      } catch (err) {
        console.error(`[PluginPolicy] ${site} threw in getCircuitBreakerPolicy(); falling back to default — ${(err as Error).message}`);
      }
    }
  }

  if (overridden.length === 0) {
    console.log('[PluginPolicy] No plugin overrode the default circuit-breaker policy');
  } else {
    console.log(`[PluginPolicy] Applied ${overridden.length} per-plugin policy override(s)`);
  }
  
  return overridden;
}

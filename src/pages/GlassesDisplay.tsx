import { Helmet } from 'react-helmet-async';
import { GlassesFlow } from '@/components/glasses/GlassesFlow';

/**
 * Ray-Ban Display prototype route (/glasses).
 *
 * Loaded on Gerrod's Ray-Ban Display glasses from this URL in Developer
 * Mode. Renders bare (no site chrome — see App.tsx) so the lens shows
 * only the guided flow. Prototype only: Meta does not support consumer
 * distribution of glasses web apps yet.
 */
export default function GlassesDisplay() {
  return (
    <>
      <Helmet>
        <title>Use Your Senses — Wrenchli for Glasses</title>
        <meta
          name="description"
          content="Guided vehicle-symptom capture for Meta AI glasses, with a preliminary assessment for drivers."
        />
      </Helmet>
      <GlassesFlow />
    </>
  );
}

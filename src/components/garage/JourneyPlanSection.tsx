import { useEffect, useState } from 'react';
import {
  getLatestJourneyPlanForVehicle,
  saveJourneyPlan,
  getServiceContracts,
  saveServiceContract,
  getRoadsideCoverage,
  saveRoadsideCoverage,
  JourneyPlanRow,
  RoadsideCoverageRow,
  VehicleServiceContractRow,
} from '@/lib/journeyPlanData';
import JourneyPlanCard from '@/components/journey/JourneyPlanCard';
import ServiceContractForm from '@/components/journey/ServiceContractForm';
import {
  RoadsideCoverageForm,
  type RoadsideCoverageValue,
} from '@/components/garage/VehicleRecordSections';
import type { RoadsideProvider } from '@/lib/roadsideCoverage';

export interface JourneyPlanSectionProps {
  vehicleId: string;
  userId: string;
  issueCategory?: string;
}

type SavePlanInput = Parameters<typeof saveJourneyPlan>[2];
type SavePlanResult = Parameters<typeof saveJourneyPlan>[3];
type SaveContractInput = Parameters<typeof saveServiceContract>[2];

export default function JourneyPlanSection({
  vehicleId,
  userId,
  issueCategory,
}: JourneyPlanSectionProps): JSX.Element {
  const [plan, setPlan] = useState<JourneyPlanRow | null>(null);
  const [contracts, setContracts] = useState<VehicleServiceContractRow[]>([]);
  const [coverage, setCoverage] = useState<RoadsideCoverageRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      getLatestJourneyPlanForVehicle(vehicleId),
      getServiceContracts(vehicleId),
      getRoadsideCoverage(vehicleId),
    ])
      .then(([planResult, contractsResult, coverageResult]) => {
        if (!active) return;
        setPlan(planResult ?? null);
        setContracts(contractsResult ?? []);
        setCoverage(coverageResult ?? null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vehicleId]);

  const handleSavePlan = async (input: SavePlanInput, result: SavePlanResult) => {
    const row = await saveJourneyPlan(userId, vehicleId, input, result);
    setPlan(row);
  };

  const handleSaveContract = async (input: SaveContractInput) => {
    const row = await saveServiceContract(userId, vehicleId, input);
    setContracts((prev) => [row, ...prev]);
  };

  const handleSaveRoadside = async (value: RoadsideCoverageValue) => {
    const row = await saveRoadsideCoverage(vehicleId, {
      hasCoverage: value.hasCoverage,
      provider: value.provider,
      providerName: value.providerName || undefined,
    });
    setCoverage(row);
  };

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">While your car is being fixed</h2>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <JourneyPlanCard
            mode="consumer"
            existingPlan={plan}
            shopCapabilities={null}
            serviceContractProvider={contracts[0]?.provider_name}
            onSave={handleSavePlan}
          />

          <div className="space-y-3">
            <h3 className="font-medium text-sm">Service contracts</h3>
            {contracts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No service contract on file yet. Add one so we can flag when repairs may be
                covered.
              </p>
            ) : (
              <ul className="space-y-2">
                {contracts.map((contract) => (
                  <li key={contract.id} className="text-sm space-y-0.5">
                    <div className="font-semibold">{contract.provider_name}</div>
                    {contract.plan_name && <div>{contract.plan_name}</div>}
                    {contract.coverage_notes && (
                      <div className="text-muted-foreground">{contract.coverage_notes}</div>
                    )}
                    {contract.expires_on && (
                      <div className="text-muted-foreground">Expires {contract.expires_on}</div>
                    )}
                    <div className="text-xs text-muted-foreground">Reported by you</div>
                  </li>
                ))}
              </ul>
            )}

            <ServiceContractForm onSave={handleSaveContract} />
          </div>

          <div className="space-y-3">
            <h3 className="font-medium text-sm">Roadside coverage</h3>
            <p className="text-sm text-muted-foreground">
              If this car cannot be driven, roadside coverage can get it to the shop.
              Record it here and it travels with your referral, so a shop never sends
              a tow you already have.
            </p>
            <RoadsideCoverageForm
              initial={
                coverage
                  ? {
                      hasCoverage: coverage.has_roadside_coverage,
                      provider:
                        (coverage.roadside_provider as RoadsideProvider | null) ??
                        null,
                      providerName: coverage.roadside_provider_name ?? '',
                    }
                  : null
              }
              onSave={handleSaveRoadside}
            />
          </div>
        </>
      )}
    </section>
  );
}

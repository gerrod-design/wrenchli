import { useState } from "react";
import { Link } from "react-router-dom";
import SEO from "@/components/SEO";
import { Copy, Check, Terminal, Code2, Zap, Shield, Key, ExternalLink, DollarSign, Wrench, MapPin, CreditCard, Glasses, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import DeveloperBilling from "@/components/DeveloperBilling";
import ApiKeyManager from "@/components/ApiKeyManager";
import { useAuth } from "@/contexts/AuthContext";

const FUNCTIONS_BASE = "https://aunrktvltmyrxtdygykt.supabase.co/functions/v1";
const BASE_URL = `${FUNCTIONS_BASE}/api-diagnose`;
const ESTIMATE_URL = `${FUNCTIONS_BASE}/api-estimate-repair`;
const VALUE_URL = `${FUNCTIONS_BASE}/api-vehicle-value`;
const MAINT_URL = `${FUNCTIONS_BASE}/api-maintenance-schedule`;
const PROVIDERS_URL = `${FUNCTIONS_BASE}/api-providers`;

const maintCurlExample = `curl -X POST "${MAINT_URL}" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{
    "vehicle": {
      "make": "Toyota",
      "model": "Camry",
      "year": 2019,
      "mileage": 47000
    },
    "last_services": [
      { "type": "oil_change", "mileage": 45000 },
      { "type": "tire_rotation", "mileage": 42000 }
    ]
  }'`;

const maintPythonExample = `import requests

API_KEY = "YOUR_API_KEY"
URL = "${MAINT_URL}"

response = requests.post(
    URL,
    headers={
        "Content-Type": "application/json",
        "x-api-key": API_KEY,
    },
    json={
        "vehicle": {
            "make": "Toyota",
            "model": "Camry",
            "year": 2019,
            "mileage": 47000,
        },
        "last_services": [
            {"type": "oil_change", "mileage": 45000},
            {"type": "tire_rotation", "mileage": 42000},
        ],
    },
)

data = response.json()
print(f"Upcoming items: {data['summary']['total_items']}")
for svc in data['upcoming_services']:
    if svc['priority'] in ('overdue', 'urgent'):
        print(f"  ⚠ {svc['label']}: {svc['priority']} ({svc['miles_until_due']} mi)")`;

const maintJsExample = `const API_KEY = "YOUR_API_KEY";
const URL = "${MAINT_URL}";

const response = await fetch(URL, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": API_KEY,
  },
  body: JSON.stringify({
    vehicle: { make: "Toyota", model: "Camry", year: 2019, mileage: 47000 },
    last_services: [
      { type: "oil_change", mileage: 45000 },
      { type: "tire_rotation", mileage: 42000 },
    ],
  }),
});

const data = await response.json();
console.log(\`Upcoming: \${data.summary.total_items} items\`);
data.upcoming_services
  .filter(s => s.priority === "overdue" || s.priority === "urgent")
  .forEach(s => console.log(\`  ⚠ \${s.label}: \${s.priority}\`));`;

const providersCurlExample = `curl "${PROVIDERS_URL}?location=48009&vehicle_make=BMW&service_type=brakes" \\
  -H "x-api-key: YOUR_API_KEY"`;

const providersPythonExample = `import requests

API_KEY = "YOUR_API_KEY"
URL = "${PROVIDERS_URL}"

response = requests.get(
    URL,
    headers={"x-api-key": API_KEY},
    params={
        "location": "48009",
        "vehicle_make": "BMW",
        "service_type": "brakes",
    },
)

data = response.json()
for shop in data["providers"]:
    verified = "✓" if shop["wrenchli_verified"] else ""
    print(f"{verified} {shop['name']} — {shop['rating']}★ ({shop['price_tier']})")`;

const providersJsExample = `const API_KEY = "YOUR_API_KEY";
const params = new URLSearchParams({
  location: "48009",
  vehicle_make: "BMW",
  service_type: "brakes",
});

const response = await fetch(\`${PROVIDERS_URL}?\${params}\`, {
  headers: { "x-api-key": API_KEY },
});

const data = await response.json();
data.providers.forEach(shop => {
  const badge = shop.wrenchli_verified ? "✓" : "";
  console.log(\`\${badge} \${shop.name} — \${shop.rating}★ (\${shop.price_tier})\`);
});`;

const providersSampleResponse = `{
  "providers": [
    {
      "id": "birmingham_auto_europe",
      "name": "Auto Europe",
      "rating": 4.9,
      "review_count": 156,
      "address": "677 S Eton St, Birmingham, MI 48009",
      "phone": "(248) 645-6300",
      "distance_miles": 0,
      "specialties": ["european", "luxury", "bmw", "mercedes", "audi"],
      "price_tier": "premium",
      "response_time": "1 hour",
      "availability": "next_day",
      "wrenchli_verified": true,
      "quote_url": "https://www.wrenchli.net/vehicle-insights?shop=birmingham_auto_europe"
    }
  ],
  "search_params": {
    "location": "48009",
    "service_type": "brakes",
    "radius_miles": 25,
    "vehicle_make": "BMW",
    "results_count": 2
  },
  "wrenchli_services": {
    "compare_quotes_url": "https://www.wrenchli.net/vehicle-insights?location=48009&service=brakes",
    "book_service_url": "https://www.wrenchli.net/for-shops",
    "get_more_options_url": "https://www.wrenchli.net/vehicle-insights?location=48009"
  }
}`;

const maintSampleResponse = `{
  "vehicle_summary": {
    "make": "Toyota",
    "model": "Camry",
    "year": 2019,
    "mileage": 47000
  },
  "full_schedule": [
    {
      "type": "oil_change",
      "label": "Oil Change",
      "interval_miles": 5000,
      "interval_months": 6,
      "estimated_cost_low": 30,
      "estimated_cost_high": 75,
      "priority": "essential",
      "description": "Replace engine oil and filter..."
    }
  ],
  "upcoming_services": [
    {
      "type": "tire_rotation",
      "label": "Tire Rotation",
      "due_mileage": 49500,
      "miles_until_due": 2500,
      "priority": "soon",
      "estimated_cost_low": 25,
      "estimated_cost_high": 50,
      "description": "Even out tire wear..."
    },
    {
      "type": "oil_change",
      "label": "Oil Change",
      "due_mileage": 50000,
      "miles_until_due": 3000,
      "priority": "upcoming",
      "estimated_cost_low": 30,
      "estimated_cost_high": 75,
      "description": "Replace engine oil and filter..."
    }
  ],
  "summary": {
    "total_items": 10,
    "overdue_count": 0,
    "urgent_count": 0,
    "estimated_total_cost_low": 535,
    "estimated_total_cost_high": 1375
  },
  "wrenchli_services": {
    "garage_url": "https://www.wrenchli.net/garage",
    "vehicle_insights_url": "https://www.wrenchli.net/vehicle-insights"
  }
}`;

const valueCurlExample = `curl -X POST "${VALUE_URL}" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{
    "vehicle": {
      "year": 2020,
      "make": "Toyota",
      "model": "Camry",
      "mileage": 45000,
      "zipCode": "90210"
    },
    "repair_cost": 1500
  }'`;

const valuePythonExample = `import requests

API_KEY = "YOUR_API_KEY"
URL = "${VALUE_URL}"

response = requests.post(
    URL,
    headers={
        "Content-Type": "application/json",
        "x-api-key": API_KEY,
    },
    json={
        "vehicle": {
            "year": 2020,
            "make": "Toyota",
            "model": "Camry",
            "mileage": 45000,
            "zipCode": "90210",
        },
        "repair_cost": 1500,
    },
)

data = response.json()
print(f"Vehicle Value: \${data['current_value']:,}")
print(f"Trend: {data['market_analysis']['trend']}")
if data['market_analysis'].get('trade_vs_repair'):
    rec = data['market_analysis']['trade_vs_repair']
    print(f"Recommendation: {rec['recommendation']}")
    print(f"Repair is {rec['repair_percentage']}% of vehicle value")`;

const valueJsExample = `const API_KEY = "YOUR_API_KEY";
const URL = "${VALUE_URL}";

const response = await fetch(URL, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": API_KEY,
  },
  body: JSON.stringify({
    vehicle: {
      year: 2020,
      make: "Toyota",
      model: "Camry",
      mileage: 45000,
      zipCode: "90210",
    },
    repair_cost: 1500,
  }),
});

const data = await response.json();
console.log(\`Vehicle Value: $\${data.current_value.toLocaleString()}\`);
console.log(\`Market Trend: \${data.market_analysis.trend}\`);
if (data.market_analysis.trade_vs_repair) {
  const rec = data.market_analysis.trade_vs_repair;
  console.log(\`Recommendation: \${rec.recommendation}\`);
  console.log(\`Repair is \${rec.repair_percentage}% of vehicle value\`);
}`;

const valueSampleResponse = `{
  "current_value": 9592,
  "confidence": 85,
  "value_breakdown": {
    "base_msrp": 24095,
    "age_depreciation": 18071,
    "mileage_adjustment": -4050,
    "regional_adjustment": 482
  },
  "market_analysis": {
    "trend": "stable",
    "optimal_sell_window": true,
    "trade_vs_repair": {
      "repair_percentage": 16,
      "recommendation": "repair_recommended",
      "reasoning": "At 16% of vehicle value, repair is still the better financial choice..."
    }
  },
  "wrenchli_services": {
    "detailed_analysis_url": "https://www.wrenchli.net/garage",
    "get_quotes_url": "https://www.wrenchli.net/vehicle-insights?year=2020&make=Toyota&model=Camry",
    "garage_management_url": "https://www.wrenchli.net/garage"
  }
}`;

const curlExample = `curl -X POST "${BASE_URL}" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{
    "symptoms": ["grinding noise when braking", "vibration in steering wheel"],
    "vehicle": {
      "year": 2019,
      "make": "Toyota",
      "model": "Camry",
      "mileage": 45000
    },
    "location": "90210"
  }'`;

const pythonExample = `import requests

API_KEY = "YOUR_API_KEY"
URL = "${BASE_URL}"

response = requests.post(
    URL,
    headers={
        "Content-Type": "application/json",
        "x-api-key": API_KEY,
    },
    json={
        "symptoms": ["grinding noise when braking", "vibration in steering wheel"],
        "vehicle": {
            "year": 2019,
            "make": "Toyota",
            "model": "Camry",
            "mileage": 45000,
        },
        "location": "90210",
    },
)

data = response.json()
print(f"Issue: {data['diagnosis']['probable_issue']}")
print(f"Urgency: {data['diagnosis']['urgency']}")
print(f"Cost: $" + str(data['diagnosis']['cost_estimate']['min']) + "-$" + str(data['diagnosis']['cost_estimate']['max']))`;

const jsExample = `const API_KEY = "YOUR_API_KEY";
const URL = "${BASE_URL}";

const response = await fetch(URL, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": API_KEY,
  },
  body: JSON.stringify({
    symptoms: ["grinding noise when braking", "vibration in steering wheel"],
    vehicle: {
      year: 2019,
      make: "Toyota",
      model: "Camry",
      mileage: 45000,
    },
    location: "90210",
  }),
});

const data = await response.json();
console.log(\`Issue: \${data.diagnosis.probable_issue}\`);
console.log(\`Urgency: \${data.diagnosis.urgency}\`);
console.log(\`Cost: $\${data.diagnosis.cost_estimate.min}-$\${data.diagnosis.cost_estimate.max}\`);`;

const sampleResponse = `{
  "diagnosis": {
    "probable_issue": "Brake System Issue",
    "description": "Grinding noises typically indicate worn brake pads...",
    "urgency": "high",
    "cost_estimate": { "min": 200, "max": 600 }
  },
  "recommendations": {
    "immediate_action": "Schedule brake inspection within 48 hours",
    "safety_advice": "Avoid heavy braking and increase following distance",
    "diy_feasible": false
  },
  "wrenchli_services": {
    "get_quotes_url": "https://www.wrenchli.net/vehicle-insights?...",
    "find_shops_url": "https://www.wrenchli.net/for-shops"
  }
}`;

const estimateCurlExample = `curl -X POST "${ESTIMATE_URL}" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{
    "diagnosis_title": "Worn Brake Pads",
    "diagnosis_code": "",
    "vehicle_year": "2019",
    "vehicle_make": "Toyota",
    "vehicle_model": "Camry",
    "zip_code": "48201",
    "urgency": "high"
  }'`;

const estimateSampleResponse = `{
  "metro_area": "Metro Area",
  "cost_low": 200,
  "cost_high": 450,
  "parts_estimate": "$80–$150",
  "labor_estimate": "$120–$300",
  "labor_hours": "1.5–2.5 hours",
  "regional_notes": "Regional labor rates average $95–$130/hr",
  "what_to_expect": "Technician will replace worn brake pads and inspect rotors for damage.",
  "warranty_note": "Most shops offer 12-month/12,000-mile warranty on brake work"
}`;

function CodeBlock({ code, language, label }: { code: string; language: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative group rounded-lg overflow-hidden border border-border bg-[hsl(220,20%,12%)]">
      <div className="flex items-center justify-between px-4 py-2 bg-[hsl(220,20%,15%)] border-b border-border/30">
        <span className="text-xs font-mono text-muted-foreground">{language}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={copy}
          aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
          className="h-7 px-2 text-xs text-muted-foreground hover:text-white"
        >
          {copied ? <Check className="h-3.5 w-3.5 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed">
        <code className="text-[hsl(210,40%,85%)] font-mono whitespace-pre">{code}</code>
      </pre>
    </div>
  );
}

function SectionCard({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-6 md:p-8">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-lg bg-primary/10">
          <Icon className="h-5 w-5 text-primary" />
        </div>
        <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      </div>
      {children}
    </div>
  );
}

function DisplayClipPlayer() {
  const [playing, setPlaying] = useState(false);

  return (
    <div className="relative aspect-square w-full max-w-xl mx-auto overflow-hidden rounded-xl border border-border bg-[hsl(220,20%,12%)]">
      {playing ? (
        <video
          className="absolute inset-0 h-full w-full"
          src="/videos/wrenchli-display-howto.mp4"
          poster="/videos/wrenchli-display-howto-poster.jpg"
          controls
          autoPlay
          playsInline
          preload="none"
          aria-label="Video: Wrenchli on Ray-Ban Display, how it loads and how it works"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label="Play video: Wrenchli on Ray-Ban Display, how it loads and how it works"
          className="group absolute inset-0 block h-full w-full cursor-pointer"
        >
          <img
            src="/videos/wrenchli-display-howto-poster.jpg"
            alt="The Wrenchli primer screen on the Ray-Ban Display, asking what is going on, with four choices: hear something, see something, it feels different, something smells"
            className="h-full w-full object-cover"
          />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform group-hover:scale-105">
              <Play className="h-7 w-7 fill-current" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

export default function Developers() {
  const { user, isAdmin } = useAuth();
  return (
    <>
      <SEO
        title="API Documentation — Wrenchli Developers"
        description="Integrate Wrenchli's AI-powered vehicle assessment into your app. Code examples in Python, JavaScript, and curl."
        path="/developers"
      />

      <main className="min-h-screen bg-background pt-24 pb-20">
        <div className="container max-w-4xl mx-auto px-4">
          {/* Hero */}
          <div className="text-center mb-12">
            <Badge variant="secondary" className="mb-4 text-xs font-medium tracking-wide uppercase">
              Developer API
            </Badge>
            <h1 className="text-4xl md:text-5xl font-bold text-foreground mb-4 font-heading">
              Wrenchli Assessment API
            </h1>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Add AI-powered vehicle assessment to any application. Get instant problem identification, urgency ratings, cost estimates, and repair recommendations.
            </p>
          </div>

          {/* Quick info pills */}
          <div className="flex flex-wrap justify-center gap-3 mb-12">
            {[
              { icon: Zap, label: "REST API" },
              { icon: Shield, label: "API Key Auth" },
              { icon: Terminal, label: "JSON Response" },
            ].map(({ icon: I, label }) => (
              <div key={label} className="flex items-center gap-2 px-4 py-2 rounded-full bg-secondary text-secondary-foreground text-sm font-medium">
                <I className="h-4 w-4" />
                {label}
              </div>
            ))}
          </div>

          {/* Assessment API — OpenAPI document */}
          <SectionCard icon={Code2} title="Assessment API (api-assess)">
            <p className="text-muted-foreground mb-4">
              The symptom assessment endpoint is documented as a machine-readable OpenAPI 3
              document at{" "}
              <a href="/openapi.json" className="font-medium text-primary hover:underline">
                www.wrenchli.net/openapi.json
              </a>
              . Send a vehicle and the symptoms its owner describes; you get back a preliminary
              symptom assessment — probable issue, urgency, an estimated cost range, and
              recommended next steps. It is an assessment, not a professional inspection or a
              repair quote. Requests are authenticated with an{" "}
              <code className="px-1.5 py-0.5 rounded bg-muted text-sm font-mono">x-api-key</code>{" "}
              header and rate limited per key.
            </p>
            <pre className="rounded-lg bg-muted p-4 text-sm font-mono overflow-x-auto whitespace-pre-wrap">{`curl -X POST "https://aunrktvltmyrxtdygykt.supabase.co/functions/v1/api-assess" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{
    "vehicle": { "year": 2019, "make": "Honda", "model": "Civic", "mileage": 67200 },
    "symptoms": ["Battery warning light on and the car will not start"]
  }'

# 200 response (abridged — the full object also mirrors this under "assessment"
# and adds "recommendations" and "wrenchli_services" links):
{
  "diagnosis": {
    "probable_issue": "Charging System Issue",
    "description": "A failing alternator stops charging the battery while the engine runs, so the battery drains until the car will not start. The charging system should be tested before the battery is replaced.",
    "urgency": "high",
    "cost_estimate": { "min": 445, "max": 940 },
    "rate_source": "wrenchli_editorial_rate_table_v1"
  },
  "assessment_title": "Charging System Issue"
}`}</pre>
            <p className="text-sm text-muted-foreground mt-4">
              The legacy name <span className="font-mono text-foreground">POST /api-diagnose</span>{" "}
              serves the identical contract. Error responses use a single{" "}
              <code className="px-1.5 py-0.5 rounded bg-muted text-sm font-mono">{`{ "error": "..." }`}</code>{" "}
              shape: 400 for a missing symptom list or vehicle fields, 401 when the key header is
              absent, 403 for an unknown or deactivated key, 405 for non-POST calls, and 429 when
              the key's per-minute limit is reached.
            </p>
          </SectionCard>

          {/* Pricing & Billing */}
          <SectionCard icon={CreditCard} title="API Pricing">
            <p className="text-muted-foreground mb-6">
              Choose the plan that fits your integration needs. All plans include access to all 5 endpoints.
            </p>
            <DeveloperBilling />
          </SectionCard>

          <div className="space-y-8">
            {/* Authentication */}
            <SectionCard icon={Key} title="Authentication">
              <p className="text-muted-foreground mb-4">
                All requests require an API key passed via the <code className="px-1.5 py-0.5 rounded bg-muted text-sm font-mono">x-api-key</code> header.
                {!isAdmin && " Log in with an admin account to generate keys, or contact us."}
              </p>
              {isAdmin ? (
                <ApiKeyManager />
              ) : (
                <a href="/admin/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                  Log in to manage API Keys <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </SectionCard>

            {/* Endpoint */}
            <SectionCard icon={Terminal} title="Endpoint">
              <div className="rounded-lg bg-muted p-4 font-mono text-sm mb-4">
                <span className="font-semibold text-accent-foreground bg-accent/20 px-2 py-0.5 rounded mr-2">POST</span>
                <span className="text-foreground break-all">/api-diagnose</span>
              </div>
              <p className="text-sm text-muted-foreground mb-4">
                Assessment-named alias: <span className="font-mono text-foreground">POST /api-assess</span> — identical
                request and response contract. <span className="font-mono text-foreground">/api-diagnose</span> remains
                supported; new integrations should prefer <span className="font-mono text-foreground">/api-assess</span>.
                Responses include <span className="font-mono text-foreground">assessment_title</span> as the
                assessment-named alias of the issue title.
              </p>

              <h3 className="font-semibold text-foreground mb-2">Request Body</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Field</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Type</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Required</th>
                      <th className="py-2 font-medium text-muted-foreground">Description</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {[
                      ["symptoms", "string[]", "Yes", "List of symptoms (e.g. \"grinding noise\")"],
                      ["vehicle.year", "number", "Yes", "Model year"],
                      ["vehicle.make", "string", "Yes", "Manufacturer (e.g. Toyota)"],
                      ["vehicle.model", "string", "Yes", "Model name (e.g. Camry)"],
                      ["vehicle.mileage", "number", "No", "Current odometer reading"],
                      ["location", "string", "No", "ZIP code for local recommendations"],
                    ].map(([field, type, req, desc]) => (
                      <tr key={field} className="border-b border-border/50">
                        <td className="py-2 pr-4 font-mono text-xs">{field}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-muted-foreground">{type}</td>
                        <td className="py-2 pr-4">
                          {req === "Yes" ? (
                            <Badge variant="default" className="text-[10px] px-1.5 py-0">Required</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">Optional</span>
                          )}
                        </td>
                        <td className="py-2 text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            {/* Code Examples */}
            <SectionCard icon={Code2} title="Code Examples">
              <Tabs defaultValue="curl" className="w-full">
                <TabsList className="mb-4">
                  <TabsTrigger value="curl">cURL</TabsTrigger>
                  <TabsTrigger value="python">Python</TabsTrigger>
                  <TabsTrigger value="javascript">JavaScript</TabsTrigger>
                </TabsList>
                <TabsContent value="curl">
                  <CodeBlock code={curlExample} language="bash" label="code-lookup cURL example" />
                </TabsContent>
                <TabsContent value="python">
                  <CodeBlock code={pythonExample} language="python" label="code-lookup Python example" />
                </TabsContent>
                <TabsContent value="javascript">
                  <CodeBlock code={jsExample} language="javascript" label="code-lookup JavaScript example" />
                </TabsContent>
              </Tabs>
            </SectionCard>

            {/* Sample Response */}
            <SectionCard icon={Terminal} title="Sample Response">
              <CodeBlock code={sampleResponse} language="json" label="code-lookup sample response" />
            </SectionCard>

            {/* Estimate Repair Endpoint */}
            <div className="pt-4 border-t border-border">
              <Badge variant="secondary" className="mb-4 text-xs font-medium tracking-wide uppercase">
                Endpoint #2
              </Badge>
            </div>

            <SectionCard icon={Terminal} title="Repair Cost Estimate">
              <div className="rounded-lg bg-muted p-4 font-mono text-sm mb-4">
                <span className="font-semibold text-accent-foreground bg-accent/20 px-2 py-0.5 rounded mr-2">POST</span>
                <span className="text-foreground break-all">/api-estimate-repair</span>
              </div>
              <p className="text-muted-foreground mb-4">
                Get an AI-powered, ZIP-code-localized repair cost estimate with parts/labor breakdown. Uses the same API key authentication.
              </p>

              <h3 className="font-semibold text-foreground mb-2">Request Body</h3>
              <div className="overflow-x-auto mb-6">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Field</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Type</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Required</th>
                      <th className="py-2 font-medium text-muted-foreground">Description</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {[
                      ["assessment_title", "string", "Yes", "The identified issue (e.g. \"Worn Brake Pads\")"],
                      ["diagnosis_title", "string", "Yes", "Legacy name for assessment_title (same value)"],
                      ["zip_code", "string", "Yes", "5-digit US ZIP code for localized pricing"],
                      ["diagnosis_code", "string", "No", "DTC code if applicable (e.g. P0420)"],
                      ["vehicle_year", "string", "No", "Vehicle model year"],
                      ["vehicle_make", "string", "No", "Vehicle manufacturer"],
                      ["vehicle_model", "string", "No", "Vehicle model"],
                      ["vehicle_trim", "string", "No", "Vehicle trim level"],
                      ["diy_feasibility", "string", "No", "DIY difficulty (easy, moderate, advanced)"],
                      ["urgency", "string", "No", "Urgency level (low, medium, high)"],
                    ].map(([field, type, req, desc]) => (
                      <tr key={field} className="border-b border-border/50">
                        <td className="py-2 pr-4 font-mono text-xs">{field}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-muted-foreground">{type}</td>
                        <td className="py-2 pr-4">
                          {req === "Yes" ? (
                            <Badge variant="default" className="text-[10px] px-1.5 py-0">Required</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">Optional</span>
                          )}
                        </td>
                        <td className="py-2 text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className="font-semibold text-foreground mb-2">Example Request</h3>
              <div className="mb-6">
                <CodeBlock code={estimateCurlExample} language="bash" label="repair cost estimate cURL example" />
              </div>

              <h3 className="font-semibold text-foreground mb-2">Sample Response</h3>
              <CodeBlock code={estimateSampleResponse} language="json" label="repair cost estimate sample response" />
            </SectionCard>

            {/* Vehicle Value Endpoint */}
            <div className="pt-4 border-t border-border">
              <Badge variant="secondary" className="mb-4 text-xs font-medium tracking-wide uppercase">
                Endpoint #3
              </Badge>
            </div>

            <SectionCard icon={DollarSign} title="Vehicle Value & Repair-vs-Replace">
              <div className="rounded-lg bg-muted p-4 font-mono text-sm mb-4">
                <span className="font-semibold text-accent-foreground bg-accent/20 px-2 py-0.5 rounded mr-2">POST</span>
                <span className="text-foreground break-all">/api-vehicle-value</span>
              </div>
              <p className="text-muted-foreground mb-4">
                Get an instant vehicle market valuation with depreciation breakdown, market trend analysis, and an optional repair-vs-replace recommendation when a repair cost is provided. Uses the same API key authentication.
              </p>

              <h3 className="font-semibold text-foreground mb-2">Request Body</h3>
              <div className="overflow-x-auto mb-6">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Field</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Type</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Required</th>
                      <th className="py-2 font-medium text-muted-foreground">Description</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {[
                      ["vehicle.year", "number", "Yes", "Model year (1990–current+1)"],
                      ["vehicle.make", "string", "Yes", "Manufacturer (e.g. Toyota)"],
                      ["vehicle.model", "string", "Yes", "Model name (e.g. Camry)"],
                      ["vehicle.mileage", "number", "Yes", "Current odometer reading (0–500,000)"],
                      ["vehicle.zipCode", "string", "No", "5-digit ZIP code for regional context"],
                      ["repair_cost", "number", "No", "Repair cost to trigger repair-vs-replace analysis"],
                    ].map(([field, type, req, desc]) => (
                      <tr key={field} className="border-b border-border/50">
                        <td className="py-2 pr-4 font-mono text-xs">{field}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-muted-foreground">{type}</td>
                        <td className="py-2 pr-4">
                          {req === "Yes" ? (
                            <Badge variant="default" className="text-[10px] px-1.5 py-0">Required</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">Optional</span>
                          )}
                        </td>
                        <td className="py-2 text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className="font-semibold text-foreground mb-2">Code Examples</h3>
              <Tabs defaultValue="curl" className="w-full mb-6">
                <TabsList className="mb-4">
                  <TabsTrigger value="curl">cURL</TabsTrigger>
                  <TabsTrigger value="python">Python</TabsTrigger>
                  <TabsTrigger value="javascript">JavaScript</TabsTrigger>
                </TabsList>
                <TabsContent value="curl">
                  <CodeBlock code={valueCurlExample} language="bash" label="vehicle value cURL example" />
                </TabsContent>
                <TabsContent value="python">
                  <CodeBlock code={valuePythonExample} language="python" label="vehicle value Python example" />
                </TabsContent>
                <TabsContent value="javascript">
                  <CodeBlock code={valueJsExample} language="javascript" label="vehicle value JavaScript example" />
                </TabsContent>
              </Tabs>

              <h3 className="font-semibold text-foreground mb-2">Sample Response</h3>
              <CodeBlock code={valueSampleResponse} language="json" label="vehicle value sample response" />

              <div className="mt-4 rounded-lg border border-accent/20 bg-accent/5 p-4 text-sm text-muted-foreground">
                <strong className="text-foreground">💡 Tip:</strong> Omit <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">repair_cost</code> to get a pure valuation without the repair-vs-replace analysis. The <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">trade_vs_repair</code> field will be absent from the response.
              </div>
            </SectionCard>

            {/* Maintenance Schedule Endpoint */}
            <div className="pt-4 border-t border-border">
              <Badge variant="secondary" className="mb-4 text-xs font-medium tracking-wide uppercase">
                Endpoint #4
              </Badge>
            </div>

            <SectionCard icon={Wrench} title="Maintenance Schedule Lookup">
              <div className="rounded-lg bg-muted p-4 font-mono text-sm mb-4">
                <span className="font-semibold text-accent-foreground bg-accent/20 px-2 py-0.5 rounded mr-2">POST</span>
                <span className="text-foreground break-all">/api-maintenance-schedule</span>
              </div>
              <p className="text-muted-foreground mb-4">
                Get a full maintenance schedule with brand-specific adjustments (e.g. BMW extended oil intervals, Tesla EV exclusions), upcoming service items sorted by urgency, and cost estimates. Provide optional last-service records for accurate due-date calculation.
              </p>

              <h3 className="font-semibold text-foreground mb-2">Request Body</h3>
              <div className="overflow-x-auto mb-6">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Field</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Type</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Required</th>
                      <th className="py-2 font-medium text-muted-foreground">Description</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {[
                      ["vehicle.make", "string", "Yes", "Manufacturer (e.g. Toyota, BMW, Tesla)"],
                      ["vehicle.mileage", "number", "Yes", "Current odometer reading (0–500,000)"],
                      ["vehicle.model", "string", "No", "Model name (e.g. Camry)"],
                      ["vehicle.year", "number", "No", "Model year"],
                      ["last_services", "array", "No", "Array of {type, mileage} for last service records"],
                    ].map(([field, type, req, desc]) => (
                      <tr key={field} className="border-b border-border/50">
                        <td className="py-2 pr-4 font-mono text-xs">{field}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-muted-foreground">{type}</td>
                        <td className="py-2 pr-4">
                          {req === "Yes" ? (
                            <Badge variant="default" className="text-[10px] px-1.5 py-0">Required</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">Optional</span>
                          )}
                        </td>
                        <td className="py-2 text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className="font-semibold text-foreground mb-2">Code Examples</h3>
              <Tabs defaultValue="curl" className="w-full mb-6">
                <TabsList className="mb-4">
                  <TabsTrigger value="curl">cURL</TabsTrigger>
                  <TabsTrigger value="python">Python</TabsTrigger>
                  <TabsTrigger value="javascript">JavaScript</TabsTrigger>
                </TabsList>
                <TabsContent value="curl">
                  <CodeBlock code={maintCurlExample} language="bash" label="maintenance schedule cURL example" />
                </TabsContent>
                <TabsContent value="python">
                  <CodeBlock code={maintPythonExample} language="python" label="maintenance schedule Python example" />
                </TabsContent>
                <TabsContent value="javascript">
                  <CodeBlock code={maintJsExample} language="javascript" label="maintenance schedule JavaScript example" />
                </TabsContent>
              </Tabs>

              <h3 className="font-semibold text-foreground mb-2">Sample Response</h3>
              <CodeBlock code={maintSampleResponse} language="json" label="maintenance schedule sample response" />

              <div className="mt-4 rounded-lg border border-accent/20 bg-accent/5 p-4 text-sm text-muted-foreground">
                <strong className="text-foreground">💡 Tip:</strong> Omit <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">last_services</code> to get the full schedule with all items calculated from 0 miles. The <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">priority</code> field uses: <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">overdue</code>, <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">urgent</code> (≤1,000 mi), <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">soon</code> (≤3,000 mi), <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">upcoming</code>.
              </div>
            </SectionCard>

            {/* Service Providers Endpoint */}
            <div className="pt-4 border-t border-border">
              <Badge variant="secondary" className="mb-4 text-xs font-medium tracking-wide uppercase">
                Endpoint #5
              </Badge>
            </div>

            <SectionCard icon={MapPin} title="Service Provider Search">
              <div className="rounded-lg bg-muted p-4 font-mono text-sm mb-4">
                <span className="font-semibold text-accent-foreground bg-accent/20 px-2 py-0.5 rounded mr-2">GET</span>
                <span className="text-foreground break-all">/api-providers?location=48009</span>
              </div>
              <p className="text-muted-foreground mb-4">
                Find nearby partner repair shops. When a luxury brand (BMW, Mercedes, Audi, Lexus) is supplied, European and luxury specialists are prioritized in the results. Filter by price tier, service type, and search radius.
              </p>

              <h3 className="font-semibold text-foreground mb-2">Query Parameters</h3>
              <div className="overflow-x-auto mb-6">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Param</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Type</th>
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Required</th>
                      <th className="py-2 font-medium text-muted-foreground">Description</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {[
                      ["location", "string", "Yes", "ZIP code or city name (e.g. \"48009\", \"Birmingham\")"],
                      ["service_type", "string", "No", "Service needed (e.g. brakes, engine, general)"],
                      ["radius_miles", "number", "No", "Search radius in miles (default: 25)"],
                      ["price_range", "string", "No", "Filter: budget, mid, or premium"],
                      ["vehicle_make", "string", "No", "Vehicle make for specialist matching (e.g. BMW)"],
                    ].map(([field, type, req, desc]) => (
                      <tr key={field} className="border-b border-border/50">
                        <td className="py-2 pr-4 font-mono text-xs">{field}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-muted-foreground">{type}</td>
                        <td className="py-2 pr-4">
                          {req === "Yes" ? (
                            <Badge variant="default" className="text-[10px] px-1.5 py-0">Required</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">Optional</span>
                          )}
                        </td>
                        <td className="py-2 text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className="font-semibold text-foreground mb-2">Code Examples</h3>
              <Tabs defaultValue="curl" className="w-full mb-6">
                <TabsList className="mb-4">
                  <TabsTrigger value="curl">cURL</TabsTrigger>
                  <TabsTrigger value="python">Python</TabsTrigger>
                  <TabsTrigger value="javascript">JavaScript</TabsTrigger>
                </TabsList>
                <TabsContent value="curl">
                  <CodeBlock code={providersCurlExample} language="bash" label="service provider search cURL example" />
                </TabsContent>
                <TabsContent value="python">
                  <CodeBlock code={providersPythonExample} language="python" label="service provider search Python example" />
                </TabsContent>
                <TabsContent value="javascript">
                  <CodeBlock code={providersJsExample} language="javascript" label="service provider search JavaScript example" />
                </TabsContent>
              </Tabs>

              <h3 className="font-semibold text-foreground mb-2">Sample Response</h3>
              <CodeBlock code={providersSampleResponse} language="json" label="service provider search sample response" />

              <div className="mt-4 rounded-lg border border-accent/20 bg-accent/5 p-4 text-sm text-muted-foreground">
                <strong className="text-foreground">💡 Tip:</strong> Pass <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">vehicle_make=BMW</code> to automatically prioritize European/luxury specialists. Use <code className="px-1 py-0.5 rounded bg-muted text-xs font-mono">price_range=budget</code> to find the most affordable options.
              </div>
            </SectionCard>

            {/* Error Codes */}
            <SectionCard icon={Shield} title="Error Codes">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-medium text-muted-foreground">Status</th>
                      <th className="py-2 font-medium text-muted-foreground">Description</th>
                    </tr>
                  </thead>
                  <tbody className="text-foreground">
                    {[
                      ["400", "Invalid request — missing symptoms or vehicle info"],
                      ["401", "Missing API key"],
                      ["403", "Invalid or deactivated API key"],
                      ["429", "Rate limit exceeded — retry after 60 seconds"],
                      ["500", "Internal server error"],
                    ].map(([code, desc]) => (
                      <tr key={code} className="border-b border-border/50">
                        <td className="py-2 pr-4 font-mono font-semibold">{code}</td>
                        <td className="py-2 text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            {/* Rate Limits */}
            <SectionCard icon={Zap} title="Rate Limits">
              <p className="text-muted-foreground">
                Each API key has a configurable rate limit (default: <strong className="text-foreground">30 requests/minute</strong>). 
                If exceeded, the API returns <code className="px-1.5 py-0.5 rounded bg-muted text-sm font-mono">429</code> with 
                a <code className="px-1.5 py-0.5 rounded bg-muted text-sm font-mono">Retry-After: 60</code> header.
              </p>
            </SectionCard>

            {/* ChatGPT Plugin */}
            <div className="rounded-xl border border-accent/30 bg-accent/5 p-6 md:p-8">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-lg bg-accent/15">
                  <Zap className="h-5 w-5 text-accent" />
                </div>
                <h2 className="text-xl font-semibold text-foreground">AI Platform Integration</h2>
              </div>
              <p className="text-muted-foreground mb-3">
                Wrenchli supports the ChatGPT plugin standard. AI platforms can auto-discover the API via:
              </p>
              <div className="space-y-2 font-mono text-sm">
                <div className="rounded-lg bg-muted p-3 break-all">
                  <span className="text-muted-foreground">Plugin manifest: </span>
                  <a href="/.well-known/ai-plugin.json" target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    /.well-known/ai-plugin.json
                  </a>
                </div>
                <div className="rounded-lg bg-muted p-3 break-all">
                  <span className="text-muted-foreground">OpenAPI spec: </span>
                  <a href="/openapi.json" target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    /openapi.json
                  </a>
                </div>
              </div>
            </div>

            {/* MCP tools */}
            <div className="rounded-xl border border-border bg-card p-6 md:p-8">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Zap className="h-5 w-5 text-primary" />
                </div>
                <h2 className="text-xl font-semibold text-foreground">MCP Tools for AI Agents</h2>
              </div>
              <p className="text-muted-foreground mb-4">
                Wrenchli's MCP server at <code className="px-1.5 py-0.5 rounded bg-muted text-sm font-mono">https://www.wrenchli.net/mcp</code> offers
                three free tools to AI agents. A free API key identifies the caller: POST an agent
                name and contact email to <code className="px-1.5 py-0.5 rounded bg-muted text-sm font-mono">https://www.wrenchli.net/mcp-keys</code> and
                the key comes back instantly. Prices served by these tools are only the ranges that
                pass Wrenchli's credibility grading.
              </p>
              <ul className="space-y-2 text-sm">
                <li>
                  <Link to="/developers/price-check" className="font-medium text-primary hover:underline">check_repair_price</Link>
                  <span className="text-muted-foreground"> — a repair name returns its published price range, with the basis inside the answer.</span>
                </li>
                <li>
                  <Link to="/developers/code-lookup" className="font-medium text-primary hover:underline">lookup_trouble_code</Link>
                  <span className="text-muted-foreground"> — a trouble code returns its plain-language meaning, common causes, and urgency.</span>
                </li>
                <li>
                  <span className="font-medium text-foreground">assess_vehicle_symptoms</span>
                  <span className="text-muted-foreground"> — symptoms return likely causes, an urgency level, and questions to ask a mechanic.</span>
                </li>
              </ul>
            </div>

            {/* Ray-Ban Display developer preview */}
            <SectionCard icon={Glasses} title="Wrenchli on Ray-Ban Display">
              <p className="text-muted-foreground mb-4">
                A developer preview: Wrenchli's guided symptom capture, running on the Ray-Ban Display. The clip shows how it loads and how it works.
              </p>
              <DisplayClipPlayer />
              <p className="text-sm text-muted-foreground mt-4">
                To try it, you need a Meta developer setup with Developer Mode on. Then open wrenchli.net/glasses in the browser on the glasses.
              </p>
              <a
                href="https://www.wrenchli.net/glasses"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline mt-3"
              >
                Open the Display view <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </SectionCard>
          </div>
        </div>
      </main>
    </>
  );
}

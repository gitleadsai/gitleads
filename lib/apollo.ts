export interface ApolloEnrichment {
  email: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  linkedinUrl: string | null;
}

export async function enrichWithApollo(
  apolloApiKey: string,
  input: {
    email?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    company?: string | null;
  },
): Promise<ApolloEnrichment | null> {
  if (!apolloApiKey) {
    return null;
  }

  const body = input.email
    ? { email: input.email }
    : {
        first_name: input.firstName,
        last_name: input.lastName,
        organization_name: input.company,
      };

  try {
    const response = await fetch("https://api.apollo.io/api/v1/people/match", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": apolloApiKey,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      person?: {
        email?: string | null;
        city?: string | null;
        state?: string | null;
        country?: string | null;
        linkedin_url?: string | null;
      };
    };

    return {
      email: data.person?.email || null,
      city: data.person?.city || null,
      state: data.person?.state || null,
      country: data.person?.country || null,
      linkedinUrl: data.person?.linkedin_url || null,
    };
  } catch {
    return null;
  }
}

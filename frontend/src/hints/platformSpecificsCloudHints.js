/**
 * Field help for PlatformSpecificsStep — AWS GovCloud, Azure Government, IBM Cloud, Nutanix and Bare Metal Agent (v2.4.0 U5d-0).
 *
 * Moved verbatim out of the step so the prose is a lazily loaded chunk instead of part of the eager bundle; the step
 * reads it through usePlatformSpecificsHints() (src/hints/platformSpecificsHints.js). Keys are stable names, values
 * are the exact text the step used to inline. Edit the text here.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
/* eslint-disable max-len */
export default {
  // AWS GovCloud region (was PlatformSpecificsStep.jsx:644)
  awsAwsGovCloudRegion: `AWS GovCloud region where the OpenShift cluster will be deployed.

**Important:** AWS GovCloud is a SEPARATE cloud partition from AWS Commercial - it has physically and logically isolated infrastructure, different API endpoints, separate account system, and stricter compliance controls (FedRAMP High, DoD IL2-5, ITAR, CJIS). You MUST have an AWS GovCloud account to use these regions - commercial AWS accounts cannot access GovCloud regions.

**Why it matters:** GovCloud regions are designed for US federal, state, local, and tribal government customers, plus contractors handling controlled unclassified information (CUI) or export-controlled data. All GovCloud datacenters are on US soil, staffed by US citizens, with enhanced audit/compliance capabilities. Common GovCloud regions: 'us-gov-west-1' (US West - Oregon/California), 'us-gov-east-1' (US East - Ohio).

**Critical:** Once you choose a region, the cluster is permanently tied to it - you cannot migrate to a different region without rebuilding. Region choice impacts latency to end users, disaster recovery planning (each region is independent with separate AZs), and compliance (some regulations mandate specific geographic locations). For multi-AZ high availability, the installer automatically spreads nodes across availability zones within the selected region (most GovCloud regions have 3 AZs).

**Network connectivity:** Ensure your network can reach the selected region's API endpoints and that your mirror registry (if disconnected) is accessible from that region.

**Example:** 'us-gov-west-1' for West Coast federal agencies, 'us-gov-east-1' for East Coast deployments.`,
  // RHCOS AMI ID (optional; gov/secret regions) (was PlatformSpecificsStep.jsx:678)
  awsRhcosAMIID: `Amazon Machine Image (AMI) ID for Red Hat CoreOS (RHCOS) in the selected AWS GovCloud region.

**What is RHCOS:**
Red Hat CoreOS is the operating system that runs on all OpenShift cluster nodes

**Default behavior (recommended):**
Leave blank to let the installer auto-discover the correct AMI. Click "Refresh from installer" button to fetch the recommended AMI ID for your selected region and OpenShift version from official Red Hat metadata.

**When to set manually:**
1. **Disconnected/airgap installations** - Installer cannot reach Red Hat metadata servers; you must pre-upload the RHCOS AMI to your AWS account and enter its ID here
2. **AWS Secret or Top Secret regions** - Not in public Red Hat metadata
3. **Specific RHCOS version** - Testing or compatibility requirements
4. **Custom RHCOS images** - Site-specific modifications (advanced use case)

**What is an AMI:**
A pre-configured virtual machine image containing an operating system and software. AWS uses AMIs as templates to launch EC2 instances. Each AWS region has separate AMI IDs - an AMI in us-gov-west-1 has a different ID than the same image in us-gov-east-1.

**AMI ID format:**
ami-xxxxxxxxxxxxxxxxx (17 characters after "ami-")

**Critical requirements - AMI must match:**
⚠️ **Your selected region**
⚠️ **Your selected OpenShift version** - RHCOS versions are tied to OpenShift releases (4.14 uses different RHCOS than 4.15)
⚠️ **The architecture** - x86_64 for most installs, arm64 for Graviton instances

**Important:**
Using the wrong AMI will cause installation to fail or produce unstable clusters

**Auto-filled badge:**
Indicates the installer metadata populated this field automatically

**For connected installs:**
Leave blank or use the Refresh button - the installer handles AMI discovery automatically

**Example:**
ami-0a1b2c3d4e5f6g7h8 (but use Refresh button instead of guessing)`,
  // VPC mode (was PlatformSpecificsStep.jsx:751)
  awsVpcMode: `Choose whether the OpenShift installer creates a new VPC and subnets (installer-managed, the default) or you provide existing subnet IDs (existing subnets, common for production/regulated environments).

**What is a VPC:** A Virtual Private Cloud (VPC) is an isolated virtual network in AWS where you launch resources (EC2 instances, load balancers, databases). It has its own IP address range (CIDR), subnets across availability zones, route tables, internet gateways, and security groups.

**Installer-managed VPC (default):** The installer creates a new VPC, subnets (public and private subnets across multiple AZs), internet gateway, NAT gateways, route tables, and security groups automatically. This is the simplest option - no pre-configuration needed, good for development/testing or when you have no existing network infrastructure. The installer cleans up the VPC if installation fails.

**Existing subnets:** You provide pre-created subnet IDs, and the installer uses them for cluster nodes. Choose this when: (1) Your organization has centralized network teams managing VPCs (common in enterprises). (2) Compliance requires specific network topologies (e.g., no internet gateways, private-only subnets, custom routing). (3) You need to integrate with existing on-premises networks via VPN/Direct Connect. (4) You want to share a VPC across multiple clusters or applications. (5) Disconnected/airgap installs (no public subnets or internet access).

**Important:** When using existing subnets, you must provide subnet IDs in the 'Subnets' field below - typically 3+ subnet IDs spread across different availability zones for high availability (one subnet per AZ). The subnets must have sufficient IP addresses available (at least 20-30 IPs per subnet for a small cluster), correct routing (public subnets need internet gateway route, private subnets need NAT gateway or proxy for outbound), and proper security group rules (allow cluster traffic).

**Networking tab vs VPC subnets:** The Networking tab's Machine/Cluster/Service CIDRs are for internal Kubernetes networking (pod IPs, service IPs) - they are separate from the AWS VPC subnet CIDRs (where EC2 instances get IPs).

**Example:** Choose 'Installer-managed' for quick dev clusters, 'Existing subnets' for production with pre-configured networking.`,
  // Subnet IDs (required for existing VPC) (was PlatformSpecificsStep.jsx:780)
  awsSubnetIDs: `One or more AWS subnet IDs for the existing VPC.

**What are subnets:**
Subnets are network segments within your VPC where OpenShift VMs will be deployed. Each subnet has a CIDR block and resides in a specific availability zone.

**Required for:**
When using an existing VPC (not creating a new one), you must provide subnet IDs for the installer to place cluster nodes.

**Subnet roles (OpenShift 4.20+):**
Optionally assign roles to subnets:
• **control-plane:** Subnets for master nodes
• **compute:** Subnets for worker nodes
• **edge:** Subnets for edge compute nodes

**Important:**
If you assign roles to any subnet, ALL subnets must have at least one role, and all required roles must be covered.

**Format:**
subnet-abc123 (AWS subnet ID format)

**Example:**
subnet-0abc123def456 (us-east-1a)
subnet-0def456abc789 (us-east-1b)`,
  // Roles (optional) (was PlatformSpecificsStep.jsx:819)
  awsRoles: `Subnet roles define which OpenShift infrastructure components can use each subnet in existing VPC deployments (OpenShift 4.20+). Leave unassigned to let the installer auto-assign roles, or explicitly assign roles for fine-grained control.

**What are roles:** When you provide existing subnets, OpenShift needs to know which subnets to use for which purposes (cluster nodes, bootstrap, load balancers). Roles tag subnets with their intended use.

**Available roles:** 'ClusterNode' (control plane and worker node VMs land here - required), 'BootstrapNode' (temporary bootstrap VM - required for install), 'IngressControllerLB' (load balancer for ingress/apps traffic - *.apps.<cluster>.<domain>), 'ControlPlaneExternalLB' (load balancer for external API access - api.<cluster>.<domain> - skip this if publish=Internal), 'ControlPlaneInternalLB' (load balancer for internal API access).

**How to assign:** Multi-select one or more roles per subnet. For example, a public subnet might have roles: ClusterNode, BootstrapNode, IngressControllerLB, ControlPlaneExternalLB. A private subnet might have: ClusterNode, ControlPlaneInternalLB.

**Important rules:** (1) If you assign ANY role to ANY subnet, you MUST assign at least one role to EVERY subnet (no mix of auto-assigned and manually-assigned). (2) All required roles must be covered across your subnets - you cannot omit ClusterNode or BootstrapNode. (3) For External publish mode, include ControlPlaneExternalLB on at least one subnet. (4) Subnets can have multiple roles - a single subnet can be used for nodes AND load balancers.

**When to leave blank:** Leave roles unassigned for simpler deployments - the installer will auto-assign roles based on subnet types (public vs private) and tags.

**When to set explicitly:** Set roles when you have specific subnet isolation requirements (e.g., load balancers only in public subnets, nodes only in private subnets), or when the auto-assignment doesn't match your network architecture.

**Example:** Public subnet gets ClusterNode + BootstrapNode + IngressControllerLB + ControlPlaneExternalLB, Private subnet gets ClusterNode + ControlPlaneInternalLB.`,
  // Hosted zone ID (omit if not using Route 53) (was PlatformSpecificsStep.jsx:862)
  awsHostedZoneID: `AWS Route 53 hosted zone ID for your base domain (the parent domain under which the OpenShift cluster DNS records will be created). Leave blank UNLESS you are using existing subnets (VPC mode = Existing subnets) AND you have a pre-existing Route 53 hosted zone for your base domain.

**What is Route 53 hosted zone:** Route 53 is AWS's managed DNS service. A hosted zone is a container for DNS records for a specific domain (e.g., 'example.com'). It contains records like A, CNAME, NS that route traffic to your infrastructure. When you create a hosted zone, AWS assigns it a unique ID like 'Z1234567890ABC'.

**Why you might set this:** When using existing VPC/subnets, you often have an existing Route 53 hosted zone for your corporate domain. The OpenShift installer needs to create DNS records for the cluster (api.<cluster>.<domain>, *.apps.<cluster>.<domain>, etcd records, etc.). By providing the hosted zone ID, you tell the installer where to create those records.

**When to leave blank:** (1) Installer-managed VPC mode - the installer creates a new hosted zone automatically. (2) You're not using Route 53 for DNS (e.g., using external DNS servers, bind, corporate DNS). (3) You'll manage DNS records manually or via automation outside the installer.

**Important:** The hosted zone must exist BEFORE installation and must be for your base domain (set in Identity & Access step). For example, if base domain is 'openshift.example.com', you need a hosted zone for 'openshift.example.com' (or 'example.com' if you're creating a subdomain). The zone must be in the same AWS account (unless using shared VPC with cross-account access, see 'Hosted zone role ARN' below).

**Finding the hosted zone ID:** In AWS Console → Route 53 → Hosted zones → click your domain → copy the 'Hosted zone ID' (starts with Z, ~13-14 characters). Or via AWS CLI: 'aws route53 list-hosted-zones-by-name --dns-name example.com'.

**Example:** 'Z1234567890ABC' (but use your actual hosted zone ID). Most installer-managed VPC installs should leave this blank.`,
  // Hosted zone role ARN (required for shared VPC) (was PlatformSpecificsStep.jsx:896)
  awsHostedZoneRoleARN: `Amazon Resource Name (ARN) of an IAM role in the AWS account that owns the Route 53 hosted zone, used for cross-account DNS record creation in shared VPC scenarios. REQUIRED ONLY when 'Hosted zone is in another account (shared VPC)' checkbox is enabled.

**What is this:** In enterprise AWS environments, you often have separate AWS accounts - e.g., a central 'networking' account owns VPCs and DNS (Route 53 hosted zones), while application teams have separate accounts for running workloads. When you install OpenShift in account A but the Route 53 hosted zone lives in account B, the installer needs permission to create DNS records in account B's hosted zone. You grant this permission via a cross-account IAM role.

**How it works:** (1) In the account that owns the Route 53 hosted zone (account B), create an IAM role with Route 53 permissions (route53:ChangeResourceRecordSets, route53:ListHostedZones, route53:GetChange on the hosted zone). (2) Configure the role's trust policy to allow the installation account (account A) to assume the role. (3) Copy the role's ARN and enter it here. (4) The installer uses STS AssumeRole to temporarily assume this role when creating DNS records.

**ARN format:** 'arn:aws-us-gov:iam::<account-id>:role/<role-name>' for AWS GovCloud (note 'aws-us-gov' partition, not 'aws'). Example: 'arn:aws-us-gov:iam::123456789012:role/OpenShiftDNSAccess'.

**Important:** The role must have permissions on the specific hosted zone you specified in 'Hosted zone ID' above. The trust policy must allow the AWS account where you're installing OpenShift to assume the role (typically via the IAM user or role credentials you use for installation).

**When to use:** Only for shared VPC + cross-account Route 53 scenarios. If your hosted zone and cluster are in the same AWS account, DO NOT set this - leave the checkbox unchecked. Common in large enterprises with centralized networking teams. You can verify the role ARN in AWS Console → IAM → Roles → <role-name> → ARN, or via CLI: 'aws iam get-role --role-name OpenShiftDNSAccess'.

**Example:** 'arn:aws-us-gov:iam::999888777666:role/SharedVPC-Route53-Role'.`,
  // Load balancer type (optional) (was PlatformSpecificsStep.jsx:925)
  awsLoadBalancerType: `AWS load balancer type to use for cluster API and default ingress router endpoints. Leave blank to use AWS/OpenShift defaults (typically Classic for older regions, NLB for newer).

**What are these:** AWS offers multiple load balancer types - Classic ELB (Elastic Load Balancer, the original), NLB (Network Load Balancer, Layer 4 TCP/UDP), and ALB (Application Load Balancer, Layer 7 HTTP/HTTPS - not used by OpenShift for API/ingress).

**Options:** 'Classic' (legacy Elastic Load Balancer, Layer 7 for HTTP/HTTPS and Layer 4 for TCP) - older technology, still works but being phased out by AWS. 'NLB' (Network Load Balancer, Layer 4 TCP/UDP with optional TLS termination) - recommended for most installations, better performance, lower latency, static IP support, more efficient health checks.

**Recommendation:** Use NLB unless you have a specific compatibility requirement for Classic ELB. NLB is the modern choice with better performance characteristics.

**Why NLB is better:** (1) Lower latency (Layer 4 forwarding vs Layer 7 proxy). (2) Can handle millions of requests per second. (3) Static IP addresses (useful for firewall rules, IP whitelisting). (4) Preserves source IP by default (better for audit logs, access control). (5) More cost-effective at scale. (6) Better TLS termination options.

**When to use Classic:** (1) Legacy environments with existing Classic ELB dependencies. (2) Very specific Layer 7 features needed (rare for OpenShift). (3) Compatibility with older AWS SDK/tooling that doesn't support NLB.

**Important:** This setting affects BOTH the API load balancer (for accessing the Kubernetes API at api.<cluster>.<domain>) and the default ingress controller load balancer (for routing app traffic to *.apps.<cluster>.<domain>). You can change the ingress load balancer type post-install via IngressController resource, but the API load balancer type is set at install time. For most GovCloud installations, NLB is the right choice.

**Example:** Choose 'NLB' for new installations unless you have a specific reason not to.`,
  // Control plane instance type (optional) (was PlatformSpecificsStep.jsx:959)
  awsControlPlaneInstanceType: `AWS EC2 instance type to use for control plane (master) nodes. Leave blank to use OpenShift installer defaults (typically m5.xlarge - 4 vCPUs, 16 GB RAM). Control plane nodes run etcd (cluster database), Kubernetes API server, scheduler, and controller manager - all CPU and memory intensive services.

**Sizing guidance:** Minimum for production: 4 vCPUs, 16 GB RAM (e.g., m5.xlarge). Recommended for production: 8 vCPUs, 32 GB RAM (e.g., m5.2xlarge) for clusters with 100+ nodes or many operators/CRDs. For large clusters (500+ nodes): 16+ vCPUs, 64+ GB RAM (e.g., m5.4xlarge).

**Instance type families:** 'm5' (General Purpose, balanced CPU/memory, recommended for most clusters), 'm6i' (newer generation, slightly better price/performance than m5), 'c5' (Compute Optimized, higher CPU:memory ratio, use if control plane is CPU-bound but not memory-constrained), 'r5' (Memory Optimized, higher memory:CPU ratio, rarely needed for control plane unless running many stateful operators).

**Why it matters:** Control plane performance directly impacts cluster responsiveness. etcd is especially sensitive to CPU latency and disk I/O (use instance types with EBS-optimized networking). Undersized control plane causes API slowness, failed deployments, and cluster instability. Oversized control plane wastes money - for most clusters under 100 nodes, m5.xlarge is sufficient.

**Important:** (1) All control plane nodes use the same instance type (you cannot mix types in install-config). (2) Choose instance types available in your selected AWS GovCloud region - not all types are available in all regions. (3) Consider AWS costs - larger instances are more expensive per hour. (4) Control plane nodes require EBS volumes (root volume) - instance types with EBS optimization are preferred (most m5/m6i/c5/r5 include this).

**Cannot be changed** after installation without rebuilding control plane nodes (complex, risky).

**Example:** 'm5.xlarge' for small/medium clusters (up to 100 nodes), 'm5.2xlarge' for large clusters (100-500 nodes), 'm5.4xlarge' for very large clusters (500+ nodes).`,
  // Worker instance type (optional) (was PlatformSpecificsStep.jsx:985)
  awsWorkerInstanceType: `AWS EC2 instance type to use for worker (compute) nodes. Leave blank to use OpenShift installer defaults (typically m5.large - 2 vCPUs, 8 GB RAM). Worker nodes run your application workloads (pods, containers) - they do NOT run control plane services.

**Sizing guidance:** The right instance type depends entirely on your workload characteristics. General-purpose apps (web services, microservices, CI/CD): m5.large (2 vCPUs, 8 GB) or m5.xlarge (4 vCPUs, 16 GB). CPU-intensive workloads (video encoding, scientific computing, batch processing): c5.xlarge or larger (higher CPU:memory ratio). Memory-intensive workloads (databases, caching, in-memory analytics): r5.xlarge or larger (higher memory:CPU ratio). Mixed workloads or unknown requirements: Start with m5.xlarge (balanced) and adjust based on observed utilization.

**Instance type families:** 'm5' (General Purpose, balanced, most common choice), 'm6i' (newer gen, better price/performance), 'c5/c6i' (Compute Optimized, 2:1 CPU:memory vs m5's 1:4), 'r5/r6i' (Memory Optimized, 1:8 CPU:memory), 't3' (Burstable, cheap but unpredictable performance - NOT recommended for production), 'm5n/c5n' (Enhanced networking for high-throughput apps).

**Important:** (1) This sets the DEFAULT worker instance type - you can override per-MachineSet post-install if you need different worker types for different workloads (e.g., m5.large for general workers, r5.2xlarge for database-specific workers). (2) Verify instance type availability in your selected AWS GovCloud region. (3) Consider costs - workers are the bulk of your cluster cost. Start small and scale up or change types post-install based on workload metrics. (4) More smaller workers often better than fewer large workers (improves pod distribution, failure isolation, and bin-packing efficiency). Unlike control plane, you CAN change worker instance types post-install by editing MachineSets (though existing workers keep their old type until replaced).

**Example:** 'm5.large' for light workloads, 'm5.xlarge' for general production, 'c5.2xlarge' for compute-heavy batch jobs, 'r5.2xlarge' for databases/caching.`,
  // Root volume size (GiB) (was PlatformSpecificsStep.jsx:1059)
  awsRootVolumeSize: `Size in gibibytes (GiB) for the root EBS volume attached to each EC2 instance (both control plane and worker nodes). The root volume contains the operating system (RHCOS - Red Hat CoreOS), container runtime, etcd data (on control plane), and local ephemeral storage. Leave blank to use AWS/OpenShift defaults (typically 120 GiB for control plane, 120 GiB for workers).

**Important:** This is GiB (gibibytes), not GB - 1 GiB = 1.074 GB. Common values: 100-300 GiB. For production control plane nodes, 200+ GiB is recommended to handle etcd growth and log accumulation. For workers, size depends on workload - minimal workers can use 120 GiB, but workloads with heavy local storage needs (databases, caching) should use 300+ GiB.

**Critical:** EBS volumes cannot be shrunk after creation, only expanded - plan for growth upfront. You can expand volumes post-install but it requires node draining and manual steps. Setting this value applies the same size to ALL nodes (control plane and compute); you cannot set different sizes per pool in install-config (that requires post-install customization via MachineSet). Cost consideration: larger volumes cost more per month - balance capacity needs against AWS EBS pricing.

**Example:** 200 for control plane with room to grow, 150 for general workers, 500 for workers with local databases.`,
  // Root volume type (was PlatformSpecificsStep.jsx:1080)
  awsRootVolumeType: `AWS EBS volume type for root volumes on all cluster nodes (control plane and workers). Leave blank to use the AWS default (typically gp3 - General Purpose SSD version 3, the latest and most cost-effective option).

**Common types:** gp3 (General Purpose SSD v3, recommended for most workloads - better price/performance than gp2, up to 16,000 IOPS, 1,000 MB/s throughput), gp2 (General Purpose SSD v2, older generation, still works but gp3 is better), io1/io2 (Provisioned IOPS SSD, for I/O-intensive workloads requiring guaranteed high IOPS - expensive, typically only for control plane in very large clusters where etcd performance is critical), st1 (Throughput Optimized HDD, cheap but low performance - NOT recommended for OpenShift), sc1 (Cold HDD, very cheap but very slow - NOT recommended).

**Recommendation:** Use gp3 for most installations (best balance of cost and performance). Only use io1/io2 if you have specific IOPS requirements (e.g., etcd in 500+ node clusters, or workers running high-IOPS databases).

**Why it matters:** EBS volume type affects both performance (IOPS, throughput) and cost. gp3 volumes can deliver up to 16,000 IOPS which is sufficient for almost all OpenShift workloads. io1/io2 costs significantly more but provides guaranteed IOPS above 16k. For control plane nodes, adequate IOPS is critical for etcd health - but gp3 handles this well for clusters under 500 nodes. Setting this value applies to ALL nodes in the cluster (both control plane and compute).`,
  // Root volume IOPS (optional) (was PlatformSpecificsStep.jsx:1098)
  awsRootVolumeIOPS: `Provisioned IOPS (Input/Output Operations Per Second) for EBS root volumes. Only applicable to certain volume types - leave blank for most installations.

**What is this:**
IOPS defines the maximum number of I/O operations per second the EBS volume can sustain. Higher IOPS = better disk performance for I/O-intensive workloads (etcd, databases).

**When needed:**
• **io1/io2 volume types:** IOPS is REQUIRED when using io1 or io2. You must specify between 100-64,000 IOPS for io1, or 100-256,000 IOPS for io2.
• **gp3 volumes:** IOPS is optional. Default is 3,000 IOPS (sufficient for most workloads). You can provision up to 16,000 IOPS if needed.
• **gp2, st1, sc1:** Custom IOPS is NOT supported - these types have IOPS based on volume size. Leave this field blank.

**Format:**
Number between 100 and 256,000. Higher values = higher AWS costs.

**How it's used:**
Emitted to \`controlPlane.platform.aws.rootVolume.iops\` and \`compute[].platform.aws.rootVolume.iops\` in install-config.yaml. Applied to all cluster nodes (control plane and workers).

**Important:**
⚠️ **Cost impact:** Higher IOPS significantly increases EBS costs. Only provision IOPS beyond gp3 defaults when you have specific performance requirements.
⚠️ **Control plane etcd:** For very large clusters (500+ nodes), high IOPS (10,000+) on io2 volumes can improve etcd performance, but gp3 is sufficient for most clusters.
⚠️ **Type compatibility:** Verify your volume type supports custom IOPS before setting this value.

**Example:**
5000 for tuned gp3 (better than default 3,000), 10000 for io2 control plane in large clusters, 15000 for io2 workers running high-IOPS databases.`,
  // Root volume KMS Key ARN (optional) (was PlatformSpecificsStep.jsx:1194)
  awsRootVolumeKMSKeyARN: `AWS KMS (Key Management Service) Customer Master Key ARN for encrypting EBS root volumes. Leave blank to use AWS-managed default encryption.

**What is this:**
KMS encryption allows you to use customer-managed encryption keys instead of AWS-managed keys for EBS volume encryption. This provides additional control over encryption keys, key policies, and audit trails.

**When needed:**
• **Compliance requirements:** FedRAMP, HIPAA, DoD Impact Level 4+, or other regulations requiring customer-managed encryption keys
• **Cross-account access:** When cluster nodes are in a different AWS account than the KMS key (requires key policy configuration)
• **Custom key policies:** When you need fine-grained IAM permissions for who can encrypt/decrypt volumes
• **Audit requirements:** When you need CloudTrail logs of all encryption key usage for compliance auditing

**Format:**
Full ARN of the KMS key. For AWS GovCloud: \`arn:aws-us-gov:kms:REGION:ACCOUNT-ID:key/KEY-ID\`
For standard AWS: \`arn:aws:kms:REGION:ACCOUNT-ID:key/KEY-ID\`

**How it's used:**
Emitted to \`controlPlane.platform.aws.rootVolume.kmsKeyARN\` and \`compute[].platform.aws.rootVolume.kmsKeyARN\` in install-config.yaml. Applied to all cluster nodes (control plane and workers).

**Important:**
⚠️ **Required IAM permissions:** The AWS credentials used for installation must have \`kms:Encrypt\`, \`kms:Decrypt\`, \`kms:CreateGrant\`, and \`kms:GenerateDataKey\` permissions on the specified KMS key. Installation will FAIL if permissions are missing.
⚠️ **Key policy:** The KMS key policy must allow the AWS account/role creating the cluster to use the key. Cross-account usage requires explicit key policy grants.
⚠️ **Cost:** Customer-managed KMS keys cost approximately $1/month per key, plus ~$0.03 per 10,000 encryption/decryption requests.
⚠️ **Cannot be changed** after installation without recreating all EBS volumes (complex, requires node replacement).

**Example:**
arn:aws-us-gov:kms:us-gov-west-1:123456789012:key/12345678-1234-1234-1234-123456789012`,
  // Control plane replicas (was PlatformSpecificsStep.jsx:1243)
  awsControlPlaneReplicas: `Number of control plane nodes (master nodes) to create during installation.

**Required:**
Must be an **odd number** for etcd quorum

**Standard value:**
3 (minimum for production high-availability)

**Why odd numbers:**
etcd (the cluster's key-value store) requires a quorum (majority) to function:
• **3 nodes:** Can survive 1 node failure (2 of 3 remaining = quorum)
• **5 nodes:** Can survive 2 failures (3 of 5 remaining = quorum)

**The sweet spot:**
3 nodes is optimal for most deployments - provides HA at reasonable cost

**When to use 5 nodes:**
• Very large clusters (500+ nodes)
• Need to survive 2 simultaneous control plane failures

**Never use even numbers:**
• **2 nodes:** Losing 1 = no quorum, cluster stops
• **4 nodes:** Losing 2 = no quorum, so you pay for 4 but can only survive 1 failure (same as 3 nodes)

**What runs on control plane:**
Each node runs etcd, Kubernetes API server, controller manager, and scheduler (CPU/memory intensive)

**Cloud cost:**
Control plane nodes are EC2 instances (you pay for them)

**Important:**
⚠️ **CANNOT be changed** after installation without rebuilding the cluster

**Default:** 3

**Recommendation:**
Use 5 only for very large or mission-critical clusters`,
  // Compute (worker) replicas (was PlatformSpecificsStep.jsx:1295)
  awsComputeReplicas: `Number of worker nodes (compute nodes) to create during installation.

**What workers do:**
Run your application workloads (pods, containers)

**Scalability:**
Unlike control plane, you **CAN scale workers** up or down after installation via MachineSets

**Minimum recommended:**
**2 workers** for production (allows workload redundancy and rolling updates)

**Compact cluster (0 workers):**
You can set 0 for a control-plane-only cluster (sometimes called 'compact cluster') where control plane nodes also run workloads - this is **supported but NOT recommended** for production (reduces isolation, risks resource contention with etcd/API server)

**Sizing guidance:**

• **Development/testing:** 2-3 workers
• **Production:** Start with 3+ workers
• **High availability:** Spread workers across multiple availability zones (installer does this automatically in IPI mode)
• **Stateful workloads/databases:** Consider 5+ workers for better resilience

**Cloud cost:**
Each worker is an EC2 instance - more workers = higher cost, but also more capacity

**Scaling strategy:**
Start small (3 workers) and scale up post-install as workload demands grow by editing MachineSets

**Best practice:**
Use at least **2 workers** to ensure workload pods can be rescheduled if a worker fails

**Default:** 0 (you must explicitly set a count for UPI, IPI often defaults to 3)

**Example:**
3 for small production
5 for medium
10+ for large workloads or multi-AZ redundancy`,
  // Default IAM instance profile (optional) (was PlatformSpecificsStep.jsx:1353)
  awsDefaultIAMInstanceProfile: `IAM instance profile ARN to use for all machines by default.

**What is this:**
IAM instance profile that gets attached to EC2 instances for all control plane and worker nodes. Provides AWS API permissions to instances without embedding credentials.

**When needed:**
• Custom IAM policies for machine access (S3, Secrets Manager, etc.)
• Least privilege security posture (replace broad installer credential)
• Organizational compliance requiring specific IAM roles

**Format:**
Full ARN: arn:aws-us-gov:iam::123456789012:instance-profile/MyProfile

**How it's used:**
Written to install-config.yaml platform.aws.defaultMachinePlatform.iamProfile. Installer attaches this profile to all EC2 instances during provisioning.

**Important:**
⚠️ Profile must exist before installation starts (create via AWS IAM console or CLI)
⚠️ Must have minimum permissions for cluster operation (consult OCP docs)
⚠️ Applied to all machine pools (control plane + compute) unless overridden per-pool

**Example:**
arn:aws-us-gov:iam::123456789012:instance-profile/openshift-node-profile`,
  // Default availability zones (optional) (was PlatformSpecificsStep.jsx:1386)
  awsDefaultAvailabilityZones: `Comma-separated list of AWS availability zones for machine placement.

**What is this:**
Default AZs where the installer places machines. Overrides automatic AZ selection for high availability.

**When needed:**
• Control exact AZ placement (subnet alignment, cost optimization)
• Limit deployment to specific AZs (network/compliance requirements)
• Override installer's automatic multi-AZ spread

**Format:**
Comma-separated zone names: us-gov-west-1a,us-gov-west-1b,us-gov-west-1c

**How it's used:**
Written to install-config.yaml platform.aws.defaultMachinePlatform.zones as array. Installer distributes machines across listed zones.

**Important:**
⚠️ Zones must exist in selected region (AWS GovCloud regions typically have 3 AZs)
⚠️ For HA, specify at least 3 zones (installer spreads control plane across zones)
⚠️ Zone names are region-specific (us-gov-west-1a only exists in us-gov-west-1)
⚠️ Empty = installer auto-selects all available zones (recommended for most deployments)

**Example:**
us-gov-west-1a,us-gov-west-1b,us-gov-west-1c`,
  // Publish (optional) (was PlatformSpecificsStep.jsx:1436)
  awsPublish: `Controls whether cluster endpoints are publicly accessible or private-network only.

**External (default):**
• API and ingress published to public DNS/load balancer
• Use for clusters reachable from internet or external networks
• **Required when:** Apps/API must be accessed without VPN

**Internal:**
• All cluster endpoints are private-network only
• DNS must resolve internally
• **Required by:** Some compliance regimes

**Important:**
With Internal publishing, console.redhat.com cluster management and direct Red Hat update checks will **not reach the cluster** without additional network routing

**Recommendation:**
• **External** for most installs
• **Internal** only when external exposure is explicitly prohibited`,
  // Credentials mode (optional) (was PlatformSpecificsStep.jsx:1466)
  awsCredentialsMode: `Controls how OpenShift Cloud Credential Operator (CCO) manages cloud provider credentials.

**Mint (recommended for IPI):**
• CCO creates scoped cloud credentials for each cluster component from your admin credential
• Each component gets minimal permissions (least privilege)
• **Requires:** IAM rights to create new users/roles
• **Best for:** When you have full IAM admin access

**Passthrough:**
• CCO passes your install-time admin credential to all components — no new IAM identities created
• All components share the broad admin credential
• **Use when:** Your org prohibits new IAM account creation

**Manual:**
• You provision credentials yourself before install (e.g., via ccoctl for STS/Workload Identity)
• **Required for:** Airgapped AWS STS installs, highly regulated environments
• **Security:** Most secure, most complex
• **Important:** Must run ccoctl before openshift-install

**Platform-specific:**
⚠️ Nutanix IPI always requires Manual mode (enforced automatically)`,
  // Custom service endpoints (was PlatformSpecificsStep.jsx:1508)
  awsCustomServiceEndpoints: `Custom VPC endpoint URLs for AWS services when public AWS API endpoints are not reachable. Use when deploying in restricted AWS regions (secret/top-secret partitions), fully disconnected VPCs, or PrivateLink-only environments.

**What is this:**
Service endpoints define custom URLs for AWS API services (EC2, ELB, S3, etc.) instead of the public AWS endpoint URLs. This is required when deploying in AWS VPCs that do not have internet access or are in restricted AWS partitions where standard AWS endpoints are not available.

**When needed:**
• **Airgap/disconnected deployments:** When your VPC has no internet gateway and cannot reach public AWS APIs (*.amazonaws.com)
• **AWS GovCloud Secret/Top Secret regions:** Restricted partitions with different endpoint URLs
• **PrivateLink-only access:** When all AWS service access must go through VPC endpoints (compliance requirement)
• **Custom AWS installations:** When using AWS Outposts, AWS Local Zones, or custom AWS regions with non-standard endpoints

**Format:**
Each endpoint has a service name (e.g., "ec2", "elasticloadbalancing", "s3") and a custom URL. URL format is typically \`https://SERVICE.REGION.vpce.amazonaws.com\` for VPC endpoints, or custom endpoint FQDNs for restricted regions.

**Common service names:**
• **ec2:** EC2 instance management (required for IPI instance creation)
• **elasticloadbalancing:** ELB/ALB/NLB management (required for load balancer creation)
• **s3:** S3 storage access (required for ignition configs, image registry)
• **sts:** Security Token Service (required for STS credential mode)
• **route53:** DNS management (if using Route 53)
• **tagging:** Resource tagging (for cost allocation, compliance)

**How it's used:**
Emitted to \`platform.aws.serviceEndpoints[]\` in install-config.yaml. Each entry has \`name\` (service) and \`url\` (custom endpoint). The installer uses these URLs instead of public AWS endpoints during cluster provisioning.

**Important:**
⚠️ **Only needed when public AWS endpoints are NOT reachable** - most installations should leave this empty
⚠️ **VPC endpoint prerequisites:** VPC endpoints must be created BEFORE installation and must allow traffic from cluster subnets
⚠️ **DNS resolution:** Custom endpoint URLs must be resolvable from cluster nodes (either via VPC DNS or custom DNS configuration)
⚠️ **Permissions:** IAM credentials must have permissions on the custom endpoints, not just the public AWS APIs

**Example:**
Service name: ec2, URL: https://ec2.us-gov-west-1.vpce.amazonaws.com
Service name: s3, URL: https://s3.us-gov-west-1.vpce.amazonaws.com`,
  // Region (was PlatformSpecificsStep.jsx:1610)
  azureRegion: `Azure Government region where the cluster will be deployed. This determines the physical datacenter location for all cluster resources (VMs, storage, networking).

**Common regions:**
• usgovvirginia (US Gov Virginia - primary region, most services)
• usgovtexas (US Gov Texas - secondary region)
• usgovarizona (US Gov Arizona)
• usdodeast (US DoD East - DoD IL5)
• usdodcentral (US DoD Central - DoD IL5)

**Important:** Not all Azure Government regions support all VM types or OpenShift features - usgovvirginia and usgovtexas are the most complete. Check Azure Government region availability for the VM sizes you need.

**Why it matters:** The region affects latency (choose closest to your users), compliance (DoD regions for DoD IL5 workloads), and pricing (some regions cost more). All cluster resources (VMs, managed disks, load balancers, NSGs) must be in the same region - you cannot spread a cluster across regions. For high availability across regions, you must deploy separate clusters per region.

**Data residency:** Azure Government guarantees all data stays within the selected US region - critical for compliance requirements.

**Example:** Enter 'usgovvirginia' (no quotes) for US Gov Virginia region. The exact region name must match Azure's region identifier (lowercase, no spaces). You can find region names in the Azure Government portal under Resource Groups → Create → Region dropdown, or via 'az account list-locations --output table' from Azure CLI.`,
  // Resource group name (was PlatformSpecificsStep.jsx:1644)
  azureResourceGroupName: `Name of the Azure resource group where the installer will create all cluster resources (VMs, disks, NSGs, load balancers, public IPs, availability sets, etc.). This resource group must ALREADY EXIST before installation - the installer will not create it.

**Why a resource group:** In Azure, a resource group is a container that holds related resources for an Azure solution. All cluster infrastructure goes into this one resource group for easier management, billing tracking, and cleanup (delete the entire cluster by deleting the resource group).

**Important:** Use a dedicated resource group for the OpenShift cluster - do not share it with other applications or infrastructure. The installer needs extensive permissions on this resource group (create VMs, networks, storage, etc.). After installation, the cluster's cloud-provider integration continues using this resource group to create resources like persistent volumes (managed disks) and load balancers for services.

**Naming:** Choose a descriptive name that clearly identifies this cluster (e.g., 'ocp-prod-cluster-rg' or 'openshift-dev-usgovva'). Resource group names are case-insensitive, can contain letters, numbers, hyphens, underscores, periods, and parentheses, and must not end with a period.

**Create it first:** Before running openshift-install, create this resource group in Azure Government portal or via Azure CLI: 'az group create --name <your-rg-name> --location usgovvirginia'. The resource group's region should match the region you specified above. You can find existing resource groups in Azure portal → Resource groups, or list them via 'az group list --output table'. This is DIFFERENT from baseDomainResourceGroupName (which holds the DNS zone) - you can use the same resource group for both if desired, but separating them is common.`,
  // Base domain resource group (was PlatformSpecificsStep.jsx:1665)
  azureBaseDomainResourceGroup: `Name of the Azure resource group that contains the DNS zone for your base domain (the parent domain under which the cluster will be created). This resource group must ALREADY EXIST and must contain a properly configured Azure DNS zone matching your base domain.

**What is this:** When you set a base domain like 'example.com' in Identity & Access, OpenShift needs to create DNS records for the cluster (e.g., api.my-cluster.example.com, *.apps.my-cluster.example.com). In Azure, DNS zones are managed resources that live in a resource group - this field tells the installer which resource group holds the DNS zone for your domain.

**Example:** If your base domain is 'example.com' and you have an Azure DNS zone for 'example.com' in resource group 'dns-zones-rg', enter 'dns-zones-rg' here. The installer will then create DNS records in that zone for your cluster.

**Can it be the same as cluster resource group?** Yes, you can use the same resource group name as 'Resource group name' above if your DNS zone lives in the same resource group where cluster resources will be created. Alternatively, you might have a centralized 'dns-rg' that holds DNS zones for multiple clusters/applications - that's fine too.

**Critical requirement:** The Azure service principal or managed identity used for installation must have 'DNS Zone Contributor' role (or equivalent permissions) on this resource group and the DNS zone inside it. Without DNS permissions, the installer cannot create required DNS records and installation will fail.

**Prerequisites before install:**
1. Create the resource group if it doesn't exist
2. Create an Azure DNS zone for your base domain in that resource group
3. Delegate your domain to Azure's nameservers (get NS records from the Azure DNS zone, add them to your domain registrar)
4. Verify delegation works: 'dig NS example.com' should return Azure nameservers

You can find DNS zones in Azure portal → DNS zones, or list them via 'az network dns zone list --output table'.`,
  // VNet mode (was PlatformSpecificsStep.jsx:1701)
  azureVnetMode: `Choose how Azure virtual networking is configured for the cluster.

**Installer-managed (default):**
Do not supply an existing VNet configuration. Networking resources are provisioned separately from this configuration.

**Existing VNet:**
Use a pre-existing Azure VNet and provide its network resource group and subnet names for control plane and compute nodes.`,
  // Virtual network name (was PlatformSpecificsStep.jsx:1738)
  azureVirtualNetworkName: `Name of the existing Azure VNet to install the cluster into. The VNet must already exist in the resource group specified below.

**Prerequisites:**
- VNet must exist in the specified network resource group
- VNet CIDR must have sufficient address space for cluster subnets
- Subnets for control plane and compute nodes must be pre-created within this VNet

**Example:** my-cluster-vnet`,
  // Network resource group (was PlatformSpecificsStep.jsx:1757)
  azureNetworkResourceGroup: `Name of the Azure resource group containing the existing VNet.

**What is this:**
The resource group the VNet lives in. Azure organises networking separately from compute in most enterprise subscriptions, so this is frequently not the group the cluster itself is created in.

**When it applies:**
Required when installing into an existing (bring-your-own) VNet. Not used when the installer creates the networking for you.

**Format:**
An Azure resource group name — letters, numbers, underscore, hyphen, period, parentheses; no trailing period.

**Valid values:**
A resource group that already exists in the same subscription and region as the cluster, and that actually contains the named VNet.

**How it is used:**
Becomes \`platform.azure.networkResourceGroupName\` in install-config.yaml. The installer looks the VNet and its subnets up in this group rather than in the cluster resource group.

**Important:**
⚠️ This is usually **different** from the cluster resource group above. Pointing it at the cluster group is the common mistake and fails at validation because the VNet is not found there. The installer's service principal needs read access to this group.

**Example:**
my-networking-rg`,
  // Control plane subnet (was PlatformSpecificsStep.jsx:1790)
  azureControlPlaneSubnet: `Name of the existing subnet within the VNet for control plane (master) nodes. Exactly one control plane subnet is required.

**Requirements:**
- Must exist within the specified VNet
- Must not overlap with node subnet names

**Example:** master-subnet`,
  // Publish (optional) (was PlatformSpecificsStep.jsx:1908)
  azurePublish: `Controls whether cluster endpoints are publicly accessible or private-network only.

**External (default):**
• API and ingress published to public DNS/load balancer
• Use for clusters reachable from internet or external networks
• **Required when:** Apps/API must be accessed without VPN

**Internal:**
• All cluster endpoints are private-network only
• DNS must resolve internally
• **Required by:** Some compliance regimes

**Important:**
With Internal publishing, console.redhat.com cluster management and direct Red Hat update checks will **not reach the cluster** without additional network routing

**Recommendation:**
• **External** for most installs
• **Internal** only when external exposure is explicitly prohibited`,
  // Credentials mode (optional) (was PlatformSpecificsStep.jsx:1937)
  azureCredentialsMode: `Controls how OpenShift Cloud Credential Operator (CCO) manages cloud provider credentials.

**Mint (recommended for IPI):**
• CCO creates scoped cloud credentials for each cluster component from your admin credential
• Each component gets minimal permissions (least privilege)
• **Requires:** IAM rights to create new users/roles
• **Best for:** When you have full IAM admin access

**Passthrough:**
• CCO passes your install-time admin credential to all components — no new IAM identities created
• All components share the broad admin credential
• **Use when:** Your org prohibits new IAM account creation

**Manual:**
• You provision credentials yourself before install (e.g., via ccoctl for STS/Workload Identity)
• **Required for:** Airgapped AWS STS installs, highly regulated environments
• **Security:** Most secure, most complex
• **Important:** Must run ccoctl before openshift-install

**Platform-specific:**
⚠️ Nutanix IPI always requires Manual mode (enforced automatically)`,
  // Control plane replicas (was PlatformSpecificsStep.jsx:1978)
  azureControlPlaneReplicas: `Number of control plane nodes (master nodes) to create during installation.

**Required:**
Must be an **odd number** for etcd quorum

**Standard value:**
3 (minimum for production high-availability)

**Why odd numbers:**
etcd (the cluster's key-value store) requires a quorum (majority) to function:
• **3 nodes:** Can survive 1 node failure (2 of 3 remaining = quorum)
• **5 nodes:** Can survive 2 failures (3 of 5 remaining = quorum)

**The sweet spot:**
3 nodes is optimal for most deployments - provides HA at reasonable cost

**When to use 5 nodes:**
• Very large clusters (500+ nodes)
• Need to survive 2 simultaneous control plane failures

**Never use even numbers:**
• **2 nodes:** Losing 1 = no quorum, cluster stops
• **4 nodes:** Losing 2 = no quorum, so you pay for 4 but can only survive 1 failure (same as 3 nodes)

**What runs on control plane:**
Each node runs etcd, Kubernetes API server, controller manager, and scheduler (CPU/memory intensive)

**Azure resources:**
Control plane nodes are VMs (you pay for them)

**Important:**
⚠️ **CANNOT be changed** after installation without rebuilding the cluster

**Default:** 3

**Recommendation:**
Use 5 only for very large or mission-critical clusters`,
  // Compute (worker) replicas (was PlatformSpecificsStep.jsx:2030)
  azureComputeReplicas: `Number of worker nodes (compute nodes) to create during installation.

**What workers do:**
Run your application workloads (pods, containers)

**Scalability:**
Unlike control plane, you **CAN scale workers** up or down after installation via MachineSets

**Minimum recommended:**
**2 workers** for production (allows workload redundancy and rolling updates)

**Compact cluster (0 workers):**
You can set 0 for a control-plane-only cluster (sometimes called 'compact cluster') where control plane nodes also run workloads - this is **supported but NOT recommended** for production (reduces isolation, risks resource contention with etcd/API server)

**Sizing guidance:**

• **Development/testing:** 2-3 workers
• **Production:** Start with 3+ workers
• **High availability:** Azure IPI distributes nodes across availability zones automatically (when available in the region)
• **Stateful workloads/databases:** Consider 5+ workers for better resilience

**Azure cost:**
Each worker is an Azure VM - more workers = higher cost, but also more capacity

**Scaling strategy:**
Start small (3 workers) and scale up post-install as workload demands grow by editing MachineSets

**Best practice:**
Use at least **2 workers** to ensure workload pods can be rescheduled if a worker fails

**Default:** 3

**Example:**
3 for small production
5 for medium
10+ for large workloads or multi-AZ redundancy`,
  // Default availability zones (optional) (was PlatformSpecificsStep.jsx:2088)
  azureDefaultAvailabilityZones: `Comma-separated list of Azure availability zones for machine placement.

**What is this:**
Default availability zones where the installer places VMs. Zones are physically separated datacenters within a region for fault isolation.

**When needed:**
• Control exact zone placement (align with existing infrastructure)
• Limit deployment to specific zones (regulatory/compliance requirements)
• Override installer's automatic zone selection

**Format:**
Comma-separated zone numbers: 1,2,3

**How it's used:**
Written to install-config.yaml platform.azure.defaultMachinePlatform.zones as array. Installer distributes machines across listed zones.

**Important:**
⚠️ Not all Azure Government regions support availability zones (check Azure docs for region capabilities)
⚠️ For HA, specify all available zones in the region (typically 3 zones)
⚠️ Zone numbers are region-specific (zone 1 in usgovvirginia ≠ zone 1 in usgovtexas)
⚠️ Empty = installer uses region default (may or may not use zones depending on region capabilities)

**Example:**
1,2,3 (for regions with 3 availability zones)`,
  // Default OS disk size (GB, optional) (was PlatformSpecificsStep.jsx:2123)
  azureDefaultOSDiskSize: `Default OS disk size in GB for all Azure VMs.

**What is this:**
Size of the OS disk (managed disk) attached to each VM for the operating system and container runtime storage.

**When needed:**
• Override default 128GB OS disk size
• Larger disk for container images, logs, or local storage
• Cost optimization (smaller disk if adequate for workload)

**Format:**
Integer number of gigabytes (minimum 16 GB, Azure requirement)

**How it's used:**
Written to install-config.yaml platform.azure.defaultMachinePlatform.osDisk.diskSizeGB. Installer creates all VM OS disks at this size.

**Important:**
⚠️ Minimum 16 GB (Azure enforced)
⚠️ Default 128 GB is adequate for most deployments
⚠️ Larger disk = higher Azure storage costs
⚠️ Cannot be changed after installation without node replacement
⚠️ Applied to all machine pools (control plane + workers) unless overridden per-pool

**Default:** 128 GB

**Example:**
256 (for clusters with large container images or extensive local logging)`,
  // VPC deployment mode (was PlatformSpecificsStep.jsx:2262)
  ibmCloudVpcDeploymentMode: `Determines whether the OpenShift installer creates a new IBM Cloud Virtual Private Cloud (VPC) and subnets automatically, or uses your pre-existing VPC infrastructure.

**What is an IBM Cloud VPC:**
A Virtual Private Cloud is an isolated virtual network in IBM Cloud where you deploy resources (virtual servers, load balancers, subnets). It provides network isolation, security groups, access control lists (ACLs), and connectivity options (public gateways, VPN, Direct Link).

**Deployment modes:**

**Installer-managed VPC:**
• The installer creates a new VPC, subnets (across multiple availability zones), public gateways, security groups, and load balancers automatically
• Simplest option - no pre-configuration required
• Good for development, testing, or when you have no existing network infrastructure
• The installer cleans up VPC resources if installation fails

**Existing VPC and subnets:**
• You provide pre-created VPC and subnet names, and the installer uses them for cluster nodes
• Choose this when:
  - Your organization has centralized network teams managing VPCs (common in enterprises)
  - Compliance requires specific network topologies (e.g., private-only subnets, custom routing, no public gateways)
  - You need to integrate with existing on-premises networks via VPN or Direct Link
  - You want to share a VPC across multiple clusters or applications
  - Disconnected/airgap installations (no public subnets or internet access)

**When using existing VPC:**
• You must provide VPC name and subnet names in the 'Network resource group name', 'VPC name', 'Control plane subnets', and 'Compute subnets' fields below
• The VPC must have subnets across multiple availability zones for high availability (typically 3 zones)
• Subnets must have sufficient IP addresses available (at least 20-30 IPs per subnet for a small cluster)
• For connected installs: Public gateway or floating IPs required for outbound internet access
• For disconnected: Proper routing to mirror registry and required services

**Important notes:**
• This choice controls which VPC-related fields are shown in the UI and which fields are emitted to install-config.yaml
• Installer-managed VPC is simpler but gives you less control over network topology
• Existing VPC requires more upfront setup but provides full control and integration with enterprise networking

**Example:**
Choose 'Installer-managed VPC' for quick dev clusters or proof-of-concepts. Choose 'Existing VPC and subnets' for production deployments with pre-configured enterprise networking.`,
  // Publish (optional) (was PlatformSpecificsStep.jsx:2623)
  ibmCloudPublish: `Controls whether cluster endpoints are publicly accessible or private-network only.

**External:**
Exposes API/apps via public endpoints

**Internal:**
Keeps endpoints private to your network/VPC - typical for private-cluster designs`,
  // Control plane replicas (was PlatformSpecificsStep.jsx:2649)
  ibmCloudControlPlaneReplicas: `Number of control plane nodes (master nodes) to create during installation.

**Required:**
Must be an **odd number** for etcd quorum

**Standard value:**
3 (minimum for production high-availability)

**Why odd numbers:**
etcd (the cluster's key-value store) requires a quorum (majority) to function:
• **3 nodes:** Can survive 1 node failure (2 of 3 remaining = quorum)
• **5 nodes:** Can survive 2 failures (3 of 5 remaining = quorum)

**The sweet spot:**
3 nodes is optimal for most deployments - provides HA at reasonable cost

**When to use 5 nodes:**
• Very large clusters (500+ nodes)
• Need to survive 2 simultaneous control plane failures

**Never use even numbers:**
• **2 nodes:** Losing 1 = no quorum, cluster stops
• **4 nodes:** Losing 2 = no quorum, so you pay for 4 but can only survive 1 failure (same as 3 nodes)

**What runs on control plane:**
Each node runs etcd, Kubernetes API server, controller manager, and scheduler (CPU/memory intensive)

**IBM Cloud resources:**
Control plane nodes are virtual server instances (VSIs) - you pay for them

**Important:**
⚠️ **CANNOT be changed** after installation without rebuilding the cluster

**Default:** 3

**Recommendation:**
Use 5 only for very large or mission-critical clusters`,
  // Compute (worker) replicas (was PlatformSpecificsStep.jsx:2701)
  ibmCloudComputeReplicas: `Number of worker nodes (compute nodes) to create during installation.

**What workers do:**
Run your application workloads (pods, containers)

**Scalability:**
Unlike control plane, you **CAN scale workers** up or down after installation via MachineSets

**Minimum recommended:**
**2 workers** for production (allows workload redundancy and rolling updates)

**Compact cluster (0 workers):**
You can set 0 for a control-plane-only cluster (sometimes called 'compact cluster') where control plane nodes also run workloads - this is **supported but NOT recommended** for production (reduces isolation, risks resource contention with etcd/API server)

**Sizing guidance:**

• **Development/testing:** 2-3 workers
• **Production:** Start with 3+ workers
• **High availability:** IBM Cloud IPI distributes workers across availability zones automatically (when multiple zones available in region)
• **Stateful workloads/databases:** Consider 5+ workers for better resilience

**IBM Cloud cost:**
Each worker is a VSI (virtual server instance) - more workers = higher cost, but also more capacity

**Scaling strategy:**
Start small (3 workers) and scale up post-install as workload demands grow by editing MachineSets

**Best practice:**
Use at least **2 workers** to ensure workload pods can be rescheduled if a worker fails

**Default:** 3

**Example:**
3 for small production
5 for medium
10+ for large workloads or multi-zone redundancy`,
  // Default instance profile (optional) (was PlatformSpecificsStep.jsx:2759)
  ibmCloudDefaultInstanceProfile: `Default IBM Cloud VSI profile for all machine pools.

**What is this:**
IBM Cloud Virtual Server Instance profile defining CPU/memory configuration for all nodes unless overridden per-pool.

**When needed:**
• Set default sizing for both control plane and workers
• Override installer defaults (simplifies configuration)
• Standardize VM sizing across the cluster

**Format:**
Profile naming: <family>-<vcpu>x<memory_gb>
• bx2-4x16 (Balanced 2nd gen, 4 vCPU, 16GB)
• bx2-8x32 (8 vCPU, 32GB)
• cx2-4x8 (Compute optimized)
• mx2-8x64 (Memory optimized)

**How it's used:**
Written to install-config.yaml platform.ibmcloud.defaultMachinePlatform.profile. Installer applies this to all machine pools unless per-pool override specified.

**Important:**
⚠️ Minimum 4 vCPU, 16GB RAM for control plane (etcd/API intensive)
⚠️ Profile must be available in selected region and zones
⚠️ Larger profiles = higher hourly cost
⚠️ Can be overridden per machine pool for heterogeneous sizing

**Example:**
bx2-8x32 (production standard)
bx2-4x16 (development/test)`,
  // Default availability zones (optional) (was PlatformSpecificsStep.jsx:2798)
  ibmCloudDefaultAvailabilityZones: `Comma-separated list of IBM Cloud availability zones for machine placement.

**What is this:**
Default zones where the installer places VMs. Zones are physically separated datacenters within a region for fault isolation.

**When needed:**
• Control exact zone placement
• Limit deployment to specific zones (capacity/compliance)
• Override installer's automatic multi-zone distribution

**Format:**
Comma-separated zone names: us-east-1,us-east-2,us-east-3

**How it's used:**
Written to install-config.yaml platform.ibmcloud.defaultMachinePlatform.zones as array. Installer distributes machines across listed zones.

**Important:**
⚠️ Most IBM Cloud regions have 2-3 availability zones
⚠️ For HA, specify all available zones (installer spreads control plane)
⚠️ Zone names are region-specific (us-east-1 only in us-east region)
⚠️ Empty = installer auto-selects all zones in region (recommended)
⚠️ Zones must have capacity for selected instance profiles

**Example:**
us-east-1,us-east-2,us-east-3 (for us-east region with 3 zones)
us-south-1,us-south-2 (for us-south region with 2 zones)`,
  // Subnet UUID(s) (was PlatformSpecificsStep.jsx:2944)
  nutanixSubnetUUID: `UUID or name of the Nutanix subnet (network segment/VLAN) where the OpenShift installer creates cluster VMs. This is a Nutanix infrastructure identifier, NOT an IP address range.

**What is a Nutanix Subnet:**
A subnet in Nutanix is a Layer 2 network segment (VLAN) configured in Prism Central/Element that VMs attach to for network connectivity. It's similar to a port group in vSphere.

**Important Notes:**
• This field expects a UUID (universally unique identifier) or the subnet name as shown in Prism Central
• IP address ranges (Machine/Cluster/Service CIDRs) are configured separately in the Networking tab
• All cluster VMs (control plane, workers, bootstrap) will attach to this subnet
• The subnet must have sufficient available IP addresses for all nodes

**Requirements:**
1. Subnet must exist in Prism Central before installation
2. Must be associated with the Prism Element cluster where VMs will run
3. Needs connectivity to any external services (internet, mirror registry, NTP, DNS)
4. DNS server reachable from this subnet must resolve cluster domain names
5. API and Ingress VIP addresses must be routable on this subnet

**Finding the Subnet UUID:**
In Prism Central → Network Configuration → Subnets → select your subnet → copy the UUID from the details panel. UUIDs are typically formatted like: 12345678-1234-1234-1234-123456789abc

**Multiple Subnets:**
For multi-subnet deployments, provide comma-separated UUIDs: uuid1,uuid2,uuid3

**Example:**
12345678-abcd-1234-5678-abcdef123456 or 'Production-VLAN100' or 'OCP-Network'`,
  // Storage container (optional) (was PlatformSpecificsStep.jsx:2992)
  nutanixStorageContainer: `Nutanix storage container name where cluster persistent volumes (PVs) and VM disks will be stored.

**What is a storage container:**
Similar to a datastore in vSphere - a logical storage pool spanning multiple physical disks, providing data services like compression, deduplication, and redundancy.

**Default behavior:**
Leave blank to use the cluster's default storage container (most common choice)

**When to specify a container:**
Only set this if you want OpenShift volumes in a dedicated storage container separate from other workloads

**Reasons to use dedicated container:**
• **Capacity isolation:** Dedicate container with specific capacity for OpenShift
• **Performance isolation:** Use SSD-backed container for OpenShift while other workloads use HDD
• **Billing/chargeback:** Separate storage consumption tracking
• **Compliance:** Data residency or encryption requirements that differ from default

**Requirements:**
• Container must exist before installation
• Must be accessible from the Nutanix cluster specified above
• Find container names: Prism Central → Storage → Storage Containers

**Important:**
This setting affects **persistent volumes** created by OpenShift storage classes (PVCs). VM disks for nodes themselves use the cluster's default - this is specifically for workload storage.

**Recommendation:**
For most deployments, leave blank (use default) unless you have specific storage management requirements

**Example:**
openshift-storage
ssd-container`,
  // Worker count (was PlatformSpecificsStep.jsx:3061)
  nutanixWorkerCount: `Number of worker nodes (compute nodes) to create during installation for High Availability topology.

**What workers do:**
Run your application workloads - they do **NOT** run control plane services (API, etcd, schedulers)

**Minimum required:**
**2 workers** required for HA topology (allows workload redundancy and rolling updates)

**Scalability:**
Unlike control plane nodes, you **CAN** scale workers up or down after installation

**Sizing guidance:**
• **Development/testing:** 2-3 workers
• **Production:** Start with 3-5 workers for adequate capacity and resilience
• **Mission-critical:** Consider 5+ workers for large workloads

**Resource consumption:**
Each worker is a Nutanix VM that consumes cluster resources (CPU, RAM, storage)

**Why minimum 2:**
• **1 worker:** No redundancy - if it fails or needs maintenance, workloads have nowhere to run
• **2+ workers:** Workloads can be rescheduled to surviving nodes during failures or updates

**Best practice:**
Plan worker count based on expected workload - more workers provide more total capacity and better failure resilience, but consume more Nutanix resources

**Scaling strategy:**
Start with 3 workers and scale up post-install by editing MachineSets if workload demands grow

**Default:** 3 (good starting point for most production clusters)

**Example:**
3 for small production workloads
5 for medium-sized clusters
10+ for large-scale deployments with heavy compute/memory needs`,
  // Credentials mode (was PlatformSpecificsStep.jsx:3117)
  nutanixCredentialsMode: `Controls how OpenShift Cloud Credential Operator (CCO) manages cloud provider credentials.

**Mint (recommended for IPI):**
• CCO creates scoped cloud credentials for each cluster component from your admin credential
• Each component gets minimal permissions (least privilege)
• **Requires:** IAM rights to create new users/roles
• **Best for:** When you have full IAM admin access

**Passthrough:**
• CCO passes your install-time admin credential to all components — no new IAM identities created
• All components share the broad admin credential
• **Use when:** Your org prohibits new IAM account creation

**Manual:**
• You provision credentials yourself before install (e.g., via ccoctl for STS/Workload Identity)
• **Required for:** Airgapped AWS STS installs, highly regulated environments
• **Security:** Most secure, most complex
• **Important:** Must run ccoctl before openshift-install

**Platform-specific:**
⚠️ Nutanix IPI always requires Manual mode (enforced automatically)`,
  // Publish (was PlatformSpecificsStep.jsx:3144)
  nutanixPublish: `Controls whether cluster endpoints are publicly accessible or private-network only.

**External (default):**
• API and ingress published to public DNS/load balancer
• Use for clusters reachable from internet or external networks
• **Required when:** Apps/API must be accessed without VPN

**Internal:**
• All cluster endpoints are private-network only
• DNS must resolve internally
• **Required by:** Some compliance regimes

**Important:**
With Internal publishing, console.redhat.com cluster management and direct Red Hat update checks will **not reach the cluster** without additional network routing

**Recommendation:**
• **External** for most installs
• **Internal** only when external exposure is explicitly prohibited

**Platform-specific:**
⚠️ Nutanix IPI forces External in the generated install-config`,
  // Default boot type (optional) (was PlatformSpecificsStep.jsx:3178)
  nutanixDefaultBootType: `Boot firmware type for Nutanix VMs.

**What is this:**
Boot firmware mode that determines how VMs initialize: Legacy BIOS, UEFI, or SecureBoot.

**When needed:**
• Match hardware requirements (newer systems require UEFI)
• Enable SecureBoot for compliance/security requirements
• Compatibility with specific OS/kernel versions

**Format:**
Select from dropdown: Legacy, UEFI, or SecureBoot

**How it's used:**
Written to install-config.yaml platform.nutanix.defaultMachinePlatform.bootType. Installer configures all VMs with this boot mode.

**Important:**
⚠️ Legacy (BIOS) works with all hardware but is deprecated
⚠️ UEFI recommended for modern deployments (better performance, GPT support)
⚠️ SecureBoot requires UEFI + signed bootloaders (added security, some compatibility restrictions)
⚠️ Cannot be changed after VM creation without recreating VMs

**Default:** Legacy (for backward compatibility)

**Recommendation:**
Use UEFI for new deployments, SecureBoot for high-security environments`,
};

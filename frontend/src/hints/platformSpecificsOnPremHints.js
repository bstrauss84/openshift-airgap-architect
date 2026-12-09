/**
 * Field help for PlatformSpecificsStep — vSphere, bare metal IPI and the shared Advanced options (v2.4.0 U5d-0).
 *
 * Moved verbatim out of the step so the prose is a lazily loaded chunk instead of part of the eager bundle; the step
 * reads it through usePlatformSpecificsHints() (src/hints/platformSpecificsHints.js). Keys are stable names, values
 * are the exact text the step used to inline. Edit the text here.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
/* eslint-disable max-len */
export default {
  // vCenter username (optional) (was PlatformSpecificsStep.jsx:3239)
  vsphereVcenterUsername: `Username for authenticating to vCenter Server.

**Required permissions:**
This account must have **Administrator** privileges or at minimum these permissions:
• **Datastore:** Allocate space, Browse
• **Folder:** Create, Delete
• **Host.Local operations:** Create VM
• **Network:** Assign network
• **Resource:** Assign VM to pool
• **Virtual machine.Configuration:** All

**Format:**
• administrator@vsphere.local
• DOMAIN\\username

**When required:**
• **IPI:** Required to automate infrastructure provisioning (VM creation, storage allocation, networking)
• **UPI:** Optional but helpful for validation

**Important:**
Included in install-config only when you choose to include credentials in export`,
  // vCenter password (optional) (was PlatformSpecificsStep.jsx:3273)
  vsphereVcenterPassword: `Password for the vCenter username specified above.

**How it's used:**
• **IPI:** Provisions infrastructure resources (VMs, networks, storage) during installation
• **UPI:** Used for validation workflows

**Credential handling:**
The password is included in generated install-config.yaml **only when** you choose to include credentials in export

**Important:**
⚠️ **Do not allow your browser to save this password** - it will be embedded in **plain text** in the install-config
⚠️ After installation, you can remove credentials from the file if needed`,
  // vCenter server (was PlatformSpecificsStep.jsx:3362)
  vsphereVcenterServer: `Fully qualified domain name (FQDN) or IP address of your vCenter Server.

**What is this:**
The management endpoint for your vSphere environment. The installer connects to this address to provision VMs, configure networking, and manage cluster infrastructure.

**Format:**
• FQDN: vcenter.example.com
• IP address: 192.168.1.10
• Port: Defaults to 443 (HTTPS)

**Required for:**
• **IPI:** Automated provisioning - installer creates all infrastructure
• **UPI:** Validation and placement guidance

**How it's used:**
The installer authenticates using the credentials provided above and uses this endpoint to create cluster VMs, attach networks, allocate storage, and configure compute resources.

**Example:**
vcenter.example.com (production)
192.168.1.10 (lab environment)`,
  // Datacenter (⚠️ Deprecated) (was PlatformSpecificsStep.jsx:3401)
  vsphereDatacenter: `⚠️ **DEPRECATED:** Use failureDomains[].topology.datacenter instead for multi-zone deployments.

**Migration path:**
Switch to "Use failure domains (recommended)" above and configure datacenter per failure domain for better high availability.

**What is a datacenter:**
In vSphere, a datacenter is a top-level logical container that organizes compute resources (clusters, hosts), networks, and storage (datastores).

**Requirements:**
• Must match the **exact** name shown in vCenter (case-sensitive)
• Contains the clusters, datastores, and networks you'll specify below
• Must exist before installation (installer does not create datacenters)

**How to find datacenter names:**
vCenter → Inventory → Datacenters (lists all available datacenters)

**Example:**
DC1 (simple naming)
Datacenter-Production (descriptive naming)`,
  // Default datastore (⚠️ Deprecated) (was PlatformSpecificsStep.jsx:3439)
  vsphereDefaultDatastore: `⚠️ **DEPRECATED:** Use failureDomains[].topology.datastore instead for multi-zone deployments.

**Migration path:**
Switch to "Use failure domains (recommended)" above and configure datastore per failure domain for distributed storage placement and better resilience.

**What is a datastore:**
A storage container (VMFS, NFS, vSAN, or vVols) where VM disk files (VMDK) are stored.

**Requirements:**
• Must match the **exact** name in vCenter (case-sensitive)
• Sufficient free space: **800GB minimum** for basic cluster (3 control plane + 3 workers with 120GB disks each)
• Good performance: **SSD recommended** for production
• Adequate IOPS to support etcd and workload requirements

**Storage calculation:**
• Control plane nodes: ~300GB each (etcd, OS, containers)
• Worker nodes: ~120GB each (OS, containers, ephemeral storage)
• Bootstrap (temporary): ~120GB
• Overhead: ~15-20%

**Example:**
datastore1 (default naming)
Production-SAN-01 (descriptive naming)`,
  // Compute cluster (⚠️ Deprecated) (was PlatformSpecificsStep.jsx:3481)
  vsphereComputeCluster: `⚠️ **DEPRECATED:** Legacy single-zone field. Use failureDomains[].topology.computeCluster instead.

**Migration path:**
Switch to "Use failure domains (recommended)" above and configure compute cluster per failure domain for multi-zone placement and high availability.

**What is this:**
A vSphere compute cluster is a collection of ESXi hosts that share resources and provide features like DRS (Distributed Resource Scheduler) and HA (High Availability).

**Requirements:**
• Sufficient CPU, memory, and storage for your worker node count and sizing
• **DRS enabled** recommended for automatic VM placement and load balancing
• Must match exact cluster name in vCenter (case-sensitive)

**Placement options:**
• **Same cluster:** Use same cluster for control plane and compute (simpler, fewer resources)
• **Separate clusters:** Dedicate clusters for workload isolation (production pattern)

**Important:**
This field is for **legacy single placement mode only**. When using failure domains (OpenShift 4.20+ recommended path), each failure domain specifies its own cluster.

**Example:**
Cluster-Production-01
Compute-Zone-A`,
  // VM network (⚠️ Deprecated) (was PlatformSpecificsStep.jsx:3522)
  vsphereVmNetwork: `⚠️ **DEPRECATED:** Use failureDomains[].topology.networks[] instead for multi-zone deployments.

**Migration path:**
Switch to "Use failure domains (recommended)" above and configure network(s) per failure domain for better network segmentation and high availability.

**What is this:**
vSphere network object name (Standard Port Group or Distributed Port Group) where the installer attaches virtual network interfaces (vNICs) for all cluster VMs (control plane, workers, bootstrap).

**Important distinction:**
This is a vSphere **network object name**, NOT an IP range or CIDR. The IP address ranges (Machine/Cluster/Service CIDRs) are configured separately in the Networking tab.

**Network types:**
• **Standard Port Group:** On Standard vSwitches
• **Distributed Port Group (DPG):** On Distributed vSwitches

**Critical requirements (ALL must be met):**
1. Contains the API and Ingress VIP addresses from Networking tab (IPs must be routable on this network)
2. DNS server on this network can resolve cluster domains (api.<cluster>.<domain>, *.apps.<cluster>.<domain>)
3. All cluster nodes can reach each other (no isolation/ACLs between nodes)
4. Network has connectivity to external services (internet for connected, mirror registry for disconnected, NTP)
5. Sufficient available IPs: one per VM (typically 3 control plane + N workers + 1 bootstrap = 4+N minimum)

**Networking requirements:**
The network must have available IPs within the Machine network CIDR you configured in the Networking tab.

**Multi-network setups:**
If you have multiple VLANs/networks, ensure this is the network where:
• Nodes communicate with each other
• VIPs are allocated
The installer does not support multi-homed VMs in install-config (requires post-install customization).

**How to find network names:**
vCenter → Networking → select switch → Port groups (copy exact name shown)

**Example:**
VM Network (default, simple deployments)
Production-Network (descriptive naming)
DPG-OpenShift-Prod (distributed port group)
OCP-Production-VLAN100 (VLAN-backed network)`,
  // Name (was PlatformSpecificsStep.jsx:3596)
  vsphereName: `Unique identifier for this failure domain.

**Purpose:**
Used in install-config.yaml and zone placement for referencing this failure domain

**Requirements:**
• Must be **unique** across all failure domains in your cluster
• Keep it short and descriptive
• **Format:** Lowercase alphanumeric and hyphens recommended

**How it's used:**
• Referenced by computeZones and controlPlaneZones fields for explicit node placement control
• OpenShift tracks which resources belong to which zone for high-availability placement and scheduling

**Example:**
fd-0, fd-1
zone-east-1, zone-west-1`,
  // Region (was PlatformSpecificsStep.jsx:3618)
  vsphereRegion: `Logical region identifier for grouping failure domains.

**What is a region in vSphere:**
Typically represents a single vCenter or datacenter

**Single-datacenter deployment:**
Use a simple name like 'datacenter' or 'region1'

**Multi-datacenter setups:**
Should match the openshift-region tag value you apply to vSphere resources so the installer can group nodes by region

**Topology:**
Region + Zone together define the complete failure domain topology

**Examples:**

**Single vCenter serving multiple clusters:**
Use 'datacenter' for all failure domains

**Multiple vCenters:**
Use 'east', 'west', or datacenter-specific names

**Purpose:**
Helps OpenShift understand your infrastructure layout for scheduling and availability decisions`,
  // Zone (was PlatformSpecificsStep.jsx:3647)
  vsphereZone: `Logical zone identifier within the region.

**Typically:**
Matches your vSphere compute cluster name

**Single-cluster deployment:**
Use the cluster name (e.g., Cluster1)

**Multi-cluster/multi-zone setups:**
Should match the openshift-zone tag value you apply to vSphere resources so the installer can spread nodes across zones for high availability

**Failure domain separation:**
Zone is the granular level of failure domain separation - nodes in different zones should ideally be on different compute clusters or racks to survive hardware failures

**Example:**
If you have three compute clusters (Cluster1, Cluster2, Cluster3):
1. Create three failure domains
2. Set zones: cluster1, cluster2, cluster3
3. OpenShift distributes control plane and worker nodes across these zones to maximize availability`,
  // Server (vCenter hostname, FQDN, or IP) (was PlatformSpecificsStep.jsx:3672)
  vsphereServer: `Hostname, fully qualified domain name (FQDN), or IP address of the vCenter Server managing this failure domain.

**Deployment patterns:**

**Same vCenter (common):**
Each failure domain points to the same vCenter - typical for single-datacenter multi-cluster setups

**Different vCenter instances:**
Different failure domains point to different vCenter instances - for multi-datacenter deployments

**How it's used:**
The installer uses this address with your provided credentials to provision VMs in this specific failure domain

**High availability across datacenters:**
• vcenter-east.example.com for one failure domain
• vcenter-west.example.com for another

This allows OpenShift to span multiple vCenter instances in a single cluster deployment

**Example:**
vcenter.example.com
192.168.1.10`,
  // Topology: Datacenter (was PlatformSpecificsStep.jsx:3703)
  vsphereTopologyDatacenter: `vSphere datacenter name where resources for this failure domain are located.

**Requirements:**
• Must match the **exact** datacenter name shown in vCenter (**case-sensitive**)

**What is a datacenter:**
Top-level container that organizes compute clusters, hosts, datastores, and networks

**Deployment patterns:**

**Single-datacenter:**
All failure domains typically reference the same datacenter name

**Multi-datacenter:**
Each failure domain points to its respective datacenter (e.g., East-DC, West-DC)

**How it's used:**
The installer uses this to locate other topology resources (cluster, datastore, networks) within the correct vSphere inventory structure

**How to find datacenter names:**
vCenter → Inventory → Datacenters

**Example:**
Datacenter1
Production-DC`,
  // Topology: Compute cluster (was PlatformSpecificsStep.jsx:3734)
  vsphereTopologyComputeCluster: `Full vSphere inventory path to the compute cluster where VMs for this failure domain will be provisioned. The installer validates this path with the pattern /<datacenter>/host/<cluster>.

**Format:**
/<datacenter-name>/host/<cluster-name>

**Requirements:**
• Must be a **full inventory path** starting with / (the installer rejects short names)
• The datacenter segment must match this failure domain's datacenter field
• Sufficient CPU, memory, and storage resources for nodes in this failure domain
• **DRS enabled** recommended for automatic VM placement and load balancing

**What is a compute cluster:**
Collection of ESXi hosts that share resources and provide high availability features like DRS (Distributed Resource Scheduler) and HA (High Availability)

**Zone separation:**
Each failure domain can target a different cluster - this is how you achieve **true zone separation** in vSphere (nodes in different clusters can survive cluster-level failures)

**How to find the full path:**
vCenter → Hosts and Clusters → right-click cluster → Copy Path

**Example:**
/Datacenter1/host/Cluster1
/Production-DC/host/Production-Cluster`,
  // Topology: Datastore (was PlatformSpecificsStep.jsx:3767)
  vsphereTopologyDatastore: `Absolute datastore path in vSphere inventory for VM disks in this failure domain. The installer validates this path with the pattern /<datacenter>/datastore/<datastore>.

**Format:**
/datacenter-name/datastore/datastore-name

**Requirements:**
• Must be a **full inventory path** starting with / (the installer rejects short names)
• The datacenter segment must match this failure domain's datacenter field

**What is a datastore:**
Storage container (VMFS, NFS, vSAN, or vVols) where VM disk files (VMDK) are stored

**Capacity requirements:**
The datastore must have sufficient free space for all VMs in this failure domain:
• **Control plane:** ~300GB minimum per node
• **Worker:** ~120GB minimum per node
• **Plus overhead:** 15-20%

**High availability:**
Use different datastores for different failure domains if possible (avoids single storage point of failure)

**Performance requirements:**
For production workloads, ensure:
• Good performance (SSD-backed or high-performance SAN)
• Adequate IOPS to support etcd and application workloads

**How to find datastore paths:**
vCenter → Storage → select datastore → Summary tab

**Example:**
/Datacenter1/datastore/Production-SAN-01
/Datacenter1/datastore/vsanDatastore`,
  // Topology: Networks (comma delimited) (was PlatformSpecificsStep.jsx:3808)
  vsphereTopologyNetworks: `One or more vSphere network names where OpenShift VMs in this failure domain will be connected and where cluster API/Ingress VIPs and DNS records will be assigned.

**What are vSphere networks:**
In vSphere, a "network" is a port group (standard switch) or Distributed Port Group (DPG - distributed switch) that represents a virtual network segment VMs can attach to. This field asks for the **network object name** (e.g., "VM Network", "DPG-OCP-Prod"), NOT IP address ranges or CIDRs. The IP addresses and subnet ranges for your OpenShift cluster are configured separately in the Networking tab (Machine/Cluster/Service network CIDRs). Think of this field as "which vSphere network label should VM NICs connect to" - like plugging a physical network cable into a specific switch port.

**Why this field is critical:**
OpenShift needs to know which vSphere network(s) contain the IP addresses you've allocated for the cluster's Virtual IP addresses (VIPs) - specifically the API VIP (for api.<cluster-name>.<base-domain>) and the Ingress VIP (for *.apps.<cluster-name>.<base-domain>). The installer will place DNS records and assign these VIPs on the networks you specify here. If you specify the wrong network name, the installer cannot reach your VIPs and the installation will fail during bootstrap.

**When to use multiple networks:**
- **Single network (most common):** Enter one network name (e.g., "VM Network"). All cluster VMs, VIPs, and DNS records will use this network. Use this approach when all your OpenShift traffic (management, workload, storage) shares one network segment.
- **Multiple networks (advanced):** Enter comma-separated names (e.g., "VM Network, DPG-Storage"). Multiple networks are needed when your vSphere environment separates traffic types across VLANs/port groups - for example, management traffic on one network and application traffic on another. OpenShift will attach VM NICs to all specified networks, but VIPs are typically assigned to the first network listed.

**Requirements:**
1. Network name must match **exactly** as shown in vCenter (case-sensitive, spaces included).
2. Network must exist in the same vCenter datacenter specified in this failure domain.
3. Network must contain sufficient routable IP addresses for VMs and VIPs.
4. Network must allow communication between VMs (control plane nodes, worker nodes, bootstrap) and from external clients to VIPs.
5. If using multiple failure domains, each can use different networks OR the same network - depends on your vSphere network design.

**How to find network names in vCenter:**
1. Log into vSphere Client → Select Datacenter → Select Hosts and Clusters.
2. Expand cluster → Select a host → Click "Configure" tab → "Networking" → "Virtual switches".
3. For **standard switch:** Look under "Port groups" - the "Name" column shows port group names (e.g., "VM Network").
4. For **distributed switch:** Navigate to Networking view → Select Distributed Switch → "Networks" tab shows DPG names (e.g., "DPG-OCP-Prod").
5. Copy the name exactly as shown - this is what you enter here.

**Important notes:**
• Do NOT enter IP addresses, CIDRs, or subnet masks here - this field is for vSphere network object names only.
• The network you specify must be routable to/from the network where you'll run the installer (bootstrap VM needs connectivity).
• For disconnected/airgap environments, ensure the network has access to your internal mirror registry and DNS server.
• If you're unsure which network to use, check with your vSphere admin or look at where existing VMs in vCenter are connected.

**Examples:**
• Single standard port group: \`VM Network\`
• Single distributed port group: \`DPG-OCP-Production\`
• Multiple networks: \`DPG-Management, DPG-Storage\` (comma-separated, no quotes)
• Space in name: \`OCP Prod Network\` (include spaces exactly as shown in vCenter)`,
  // Topology: RHCOS template (optional) (was PlatformSpecificsStep.jsx:3860)
  vsphereTopologyRHCOSTemplate: `Absolute path to a pre-deployed RHCOS (Red Hat CoreOS) OVA template in vSphere inventory that the installer will clone to create cluster VMs.

**Format:**
/datacenter-name/vm/folder-name/template-name

**Default behavior:**
Leave blank to use 'clusterOSImage' URL strategy (Machine pool advanced section)

**Important - Choose ONE image strategy:**
⚠️ Either set 'Topology: RHCOS template' per failure domain (useful when each zone needs a different template), OR set 'clusterOSImage' URL once for the whole cluster
⚠️ Do not set both

**How to set up:**
1. Download the RHCOS OVA for your OpenShift version from Red Hat (e.g., rhcos-4.14.0-x86_64-vmware.x86_64.ova)
2. In vCenter, right-click folder → Deploy OVF Template → select downloaded OVA → complete wizard **WITHOUT** customizing guest OS settings
3. After deploy completes, note the template's full inventory path (Hosts and Clusters view → VM → Summary tab shows path)
4. Enter that path here

**Why pre-deploy templates:**
• Disconnected/airgap environments where the installer cannot download images directly
• When you need tight control over image provenance
• For multi-zone deployments where each zone needs images on local storage

**Multiple failure domains:**
If you have 3 failure domains, you can set a different RHCOS template path for each one (useful if templates are on different datastores per zone for locality). Or use one template accessible across all zones.

**Critical requirements:**
⚠️ The template must match your selected OpenShift version - using RHCOS 4.14 template for OpenShift 4.15 will cause failures
⚠️ After deployment, do NOT power on or customize the template - the installer expects it in the pristine post-OVF-deploy state

**How to find the full path:**
vCenter → select the VM → Summary tab → VM Path field

**Example:**
/Datacenter1/vm/rhcos-templates/rhcos-4.14.0-vmware`,
  // Topology: Folder (optional) (was PlatformSpecificsStep.jsx:3918)
  vsphereTopologyFolder: `Absolute VM folder path in vSphere inventory where the installer places OpenShift VMs for this failure domain.

**Format:**
/datacenter-name/vm/folder-name
/datacenter-name/vm/parent-folder/child-folder

**Default behavior:**
Leave blank to use the default VM folder at the datacenter root

**What are VM folders:**
Organizational containers that group VMs for easier management and permission control - they **don't affect VM function**, just inventory organization

**How it's used:**
The installer creates all cluster VMs (control plane, workers, bootstrap) in this folder

**When to use:**
For production environments, using a dedicated folder helps separate OpenShift VMs from other workloads

**How to create folders:**
vCenter → VMs and Templates → right-click datacenter → New Folder

**Important:**
• The path must exist **before installation** (the installer will not create it)
• This is purely for organization and has **no impact** on networking, storage, or compute placement

**Example:**
/Datacenter1/vm/OpenShift
/Datacenter1/vm/Production/OCP-Cluster`,
  // Topology: Resource pool (optional) (was PlatformSpecificsStep.jsx:3956)
  vsphereTopologyResourcePool: `Absolute resource pool path in vSphere inventory for CPU/memory resource management of VMs in this failure domain.

**Format:**
/datacenter-name/host/cluster-name/Resources/pool-name

**Default behavior:**
Leave blank to use the cluster's root Resources pool (default)

**What are resource pools:**
Allow you to partition and allocate CPU and memory resources with reservations, limits, and shares - useful for ensuring OpenShift VMs get guaranteed resources separate from other workloads

**When to use:**
If you're sharing compute clusters with other applications, a dedicated resource pool prevents resource contention

**Requirements:**
The pool must exist before installation

**How to create resource pools:**
vCenter → Hosts and Clusters → select cluster → right-click Resources → New Resource Pool

**Recommendation:**
For most installations, the default root Resources pool is sufficient unless you need specific resource guarantees or limits

**Important:**
This setting does **NOT** affect storage (datastore) or network placement

**Example:**
/Datacenter1/host/Cluster1/Resources/OpenShift-Pool`,
  // Disk type (optional) (was PlatformSpecificsStep.jsx:4005)
  vsphereDiskType: `vSphere disk provisioning format for VM disk files (VMDKs).

**What this controls:**
How storage space is allocated on the datastore for cluster node disks

**Default:**
Leave as 'Not set' to use the datastore's default provisioning policy (recommended for most installations)

**Options:**

**thin (Thin Provisioning):**
• Allocates storage space on-demand as data is written
• A 120GB thin disk might only consume 20GB initially, growing as VM writes data
• Fast to create, space-efficient, good for most OpenShift installs

**thick (Thick Provision Lazy Zeroed):**
• Allocates full disk size immediately (120GB disk = 120GB consumed on datastore)
• Doesn't zero out blocks until first write
• Faster to create than eagerZeroedThick, more predictable I/O performance than thin

**eagerZeroedThick (Thick Provision Eager Zeroed):**
• Allocates full disk size AND zeros out all blocks at creation time
• Slowest to create (can take minutes for large disks)
• Most consistent I/O performance
• **REQUIRED** for vSphere features like Fault Tolerance

**Recommendation:**
Use 'thin' for most OpenShift installations - it's space-efficient and performs well for typical workloads

**When to use thick/eagerZeroedThick:**
1. You need guaranteed storage capacity upfront (avoiding over-subscription)
2. Predictable I/O performance is critical (e.g., etcd on control plane nodes in high-transaction clusters)
3. Your storage team mandates thick provisioning policies
4. You're enabling vSphere Fault Tolerance (requires eagerZeroedThick)

**Important - Thin provisioning:**
⚠️ Requires monitoring datastore space - if the datastore fills up, thin disk expansion can fail and VMs can pause
⚠️ Ensure adequate datastore capacity and alerts

**Scope:**
This setting applies to **ALL** cluster nodes (control plane and workers)

**Note:**
For production etcd performance, some organizations prefer thick or eagerZeroedThick for control plane nodes, but this requires post-install MachineConfig customization (install-config applies one type to all nodes)

**Example:**
Leave 'Not set' for most installs (uses datastore default, usually thin)
Set 'eagerZeroedThick' only if mandated by storage team or for Fault Tolerance requirements`,
  // Compute zones (was PlatformSpecificsStep.jsx:4077)
  vsphereComputeZones: `Comma-separated list of failure domain names where worker (compute) nodes should be deployed.

**Requirements:**
Each name must **EXACTLY** match a 'Name' field from the failure domains you defined above (case-sensitive)

**Default behavior:**
If left blank, the installer defaults to spreading workers across **ALL** defined failure domains automatically

**Why set this:**
By specifying compute zones, you control which failure domains host worker nodes for high availability

**When to set it:**
1. You want workers in only a subset of failure domains (e.g., you have 4 zones but want workers in only 3)
2. You want asymmetric placement (e.g., control plane in zones A/B/C, but workers only in zones A/B)
3. You want to explicitly document zone placement in install-config

**How it works:**
The installer distributes worker replicas evenly across the specified zones. For example:
• 6 workers + 3 zones = 2 workers per zone
• If worker count doesn't divide evenly, some zones get one extra worker

**Important:**
⚠️ The zone names here are just identifiers - they **don't create** new failure domains
⚠️ You must first define failure domains in the 'Failure domains' section above with datacenter, cluster, datastore, and network details
⚠️ This field simply references those pre-defined failure domains by name

**Format:**
Comma-separated names, spaces allowed, no quotes needed

**Example:**
fd-0, fd-1, fd-2
zone-east, zone-west (matching your failure domain names)`,
  // Control plane zones (was PlatformSpecificsStep.jsx:4118)
  vsphereControlPlaneZones: `Comma-separated list of failure domain names where control plane (master) nodes should be deployed.

**Requirements:**
Each name must **EXACTLY** match a 'Name' field from the failure domains you defined above (case-sensitive)

**Default behavior:**
If left blank, the installer defaults to spreading control plane across **ALL** defined failure domains (usually what you want)

**Why set this:**
Control plane zone placement is **CRITICAL** for cluster availability. You should spread control plane nodes across multiple failure domains (typically 3) to survive zone-level failures.

**When to set it:**
1. You want control plane in only a subset of failure domains (e.g., you have 4 zones but want control plane in only the first 3)
2. You want asymmetric placement (e.g., control plane in zones A/B/C, but workers in zones C/D/E)
3. You want to explicitly document control plane placement in install-config for compliance/architecture records

**How it works:**
OpenShift always uses 3 or 5 control plane nodes (odd number for etcd quorum):
• **3 zones specified:** One control plane node per zone
• **Fewer zones than nodes:** Some zones host multiple control plane nodes (reduces availability)
• **More zones than nodes:** Only a subset of zones get control plane nodes

**Critical for production HA:**
⚠️ You should have **AT LEAST 3 zones** specified here (one control plane node per zone)
⚠️ This ensures the cluster survives a zone failure - if one zone goes down, you still have 2/3 control plane nodes for etcd quorum
⚠️ **Never** put all control plane nodes in the same zone (defeats the purpose of failure domains)

**Format:**
Comma-separated names, spaces allowed, no quotes needed

**Example:**
fd-0, fd-1, fd-2
zone-east, zone-central, zone-west (matching your failure domain names)`,
  // Control plane replicas (was PlatformSpecificsStep.jsx:4171)
  vsphereControlPlaneReplicas: `Number of control plane nodes (master nodes) to create during installation.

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

**vSphere resources:**
Control plane nodes are VMs (consume vCPU, RAM, storage)

**Important:**
⚠️ **CANNOT be changed** after installation without rebuilding the cluster

**Default:** 3

**Recommendation:**
Use 5 only for very large or mission-critical clusters`,
  // Compute (worker) replicas (was PlatformSpecificsStep.jsx:4223)
  vsphereComputeReplicas: `Number of worker nodes (compute nodes) to create during installation.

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
• **High availability:** Spread workers across multiple failure domains if using failure domain topology
• **Stateful workloads/databases:** Consider 5+ workers for better resilience

**vSphere resources:**
Each worker is a VM - more workers = more vCPU/RAM/storage consumption

**Scaling strategy:**
Start small (3 workers) and scale up post-install as workload demands grow by editing MachineSets

**Best practice:**
Use at least **2 workers** to ensure workload pods can be rescheduled if a worker fails

**Default:** 3

**Example:**
3 for small production
5 for medium
10+ for large workloads or multi-failure-domain redundancy`,
  // osDisk.diskSizeGB (optional) (was PlatformSpecificsStep.jsx:4351)
  vsphereOsdiskDiskSizeGB: `Root disk size in gigabytes (GB) for each VM's operating system disk. Leave blank to use defaults (120GB).

**What's stored on this disk:**
• RHCOS operating system
• Container runtime (CRI-O)
• etcd data (control plane nodes only)
• Local ephemeral storage
• System logs and temporary files

**Recommended sizes:**
• **Control plane:** 120GB minimum, 200GB+ for production (etcd grows over time)
• **Workers (light):** 60-120GB for basic workloads
• **Workers (general):** 120-200GB for typical applications
• **Workers (heavy):** 200-500GB+ for local databases, caching, or high pod density

**Important considerations:**
⚠️ Cannot be easily shrunk after installation - plan for growth upfront
⚠️ Thin-provisioned by default (see diskType setting) - only consumes actual used space initially
⚠️ Applies cluster-wide to all machine pools in install-config (per-pool sizing requires post-install MachineSet customization)

**Expansion:**
Volumes CAN be expanded post-install, but it requires node draining and manual procedures. Better to oversize initially.

**Example values:**
• 120 - Minimum for production control plane
• 200 - Control plane with room to grow
• 150 - General workers
• 500 - Workers with local storage needs`,
  // cpus (optional) (was PlatformSpecificsStep.jsx:4390)
  vsphereCpus: `Number of virtual CPUs (vCPUs) to assign to each VM. Leave blank for defaults (4 vCPUs control plane, 2 vCPUs workers).

**What this controls:**
Total CPU resources available to the VM's operating system. More vCPUs = more parallel processing capacity.

**Recommended sizing:**

**Control Plane:**
• 4 vCPUs - Minimum for small clusters (<50 nodes)
• 8 vCPUs - Production clusters (50-200 nodes)
• 16+ vCPUs - Large clusters (200+ nodes) or many operators/CRDs

**Workers:**
• 2-4 vCPUs - Light workloads (web services, simple apps)
• 4-8 vCPUs - General purpose (microservices, moderate load)
• 8-16 vCPUs - Compute-intensive (batch jobs, CI/CD)
• 16+ vCPUs - Heavy workloads (databases, ML, video encoding)

**Physical resource planning:**
⚠️ vCPUs are scheduled against physical cores on ESXi hosts
⚠️ Ensure sufficient physical cores: Total vCPUs across all VMs ≤ (Physical cores × overcommit ratio)
⚠️ Typical overcommit: 2:1 for general workloads, 1:1 for latency-sensitive (etcd)
⚠️ Over-provisioning too much degrades performance

**Combined with coresPerSocket:**
cpus + coresPerSocket determine VM's virtual topology (sockets × cores). See coresPerSocket field for details.

**Example values:**
• 4 - Control plane for small clusters
• 8 - Production control plane
• 4 - General workers
• 16 - Database/compute workers`,
  // coresPerSocket (optional) (was PlatformSpecificsStep.jsx:4433)
  vsphereCorespersocket: `Number of CPU cores per virtual socket. Leave blank for defaults (all cores in one socket).

**What this controls:**
How vCPUs are presented to the guest OS as sockets and cores. Does NOT change total vCPUs.

**Formula:**
Sockets = cpus ÷ coresPerSocket

**Examples:**
• cpus=8, coresPerSocket=4 → 2 sockets × 4 cores
• cpus=8, coresPerSocket=2 → 4 sockets × 2 cores
• cpus=8, coresPerSocket=8 → 1 socket × 8 cores

**Why it matters:**

**Licensing:**
Some software licenses charge per socket (not per core). Higher coresPerSocket = fewer sockets = lower license cost.
Not relevant for OpenShift/RHCOS.

**NUMA (Non-Uniform Memory Access):**
Affects memory access patterns on large VMs (32+ vCPUs). Misaligned NUMA topology can degrade performance.

**When to set:**
• Leave blank for typical OpenShift nodes (≤16 vCPUs) - single socket is fine
• Set for very large VMs (32+ vCPUs) - consult vSphere NUMA best practices
• Set if you have specific performance tuning requirements

**Recommendation:**
⚠️ Leave blank unless you have specific reasons. Default is optimal for most deployments.

**Example:**
8 (for an 8-vCPU VM presented as 1 socket × 8 cores)`,
  // memoryMB (optional) (was PlatformSpecificsStep.jsx:4476)
  vsphereMemorymb: `Memory (RAM) in megabytes (MB) to assign to each VM.

**Default behavior:**
Leave blank to use installer defaults:
• Control plane: 16384MB (16GB)
• Workers: 8192MB (8GB)

**Control plane sizing:**
• **16GB minimum** required for production (etcd, API server, controllers are memory-intensive)
• **32GB+** recommended for large clusters (100+ nodes) or many operators

**Worker sizing:**
Size based on workload requirements:
• **8GB minimum:** Light workloads
• **16-32GB:** General applications
• **64GB+:** Memory-intensive workloads (databases, big data, ML)

**Important - Physical RAM:**
⚠️ The host must have sufficient physical RAM
⚠️ vSphere memory over-commitment (more virtual RAM than physical) can **severely impact** OpenShift performance, especially for etcd
⚠️ Always ensure adequate physical RAM is available

**Format:**
Value in MB (use multiples of 1024 for clean GB values):
• 8192 = 8GB
• 16384 = 16GB
• 32768 = 32GB
• 65536 = 64GB

**Example:**
16384 (16GB for basic control plane)
32768 (32GB for busy control plane)
16384 (16GB for general workers)
65536 (64GB for database workers)`,
  // Provisioning network (was PlatformSpecificsStep.jsx:4585)
  bareMetalProvisioningNetwork: `Configure how the provisioning network is used during bare metal installation.

**Managed (default):**
• The installer runs DHCP and TFTP on the provisioning network
• No other DHCP allowed on that network
• **Choose when:** You have a dedicated provisioning NIC and can give the installer full control

**Unmanaged:**
• Provisioning network exists but you run DHCP yourself
• Virtual media is recommended, PXE still possible
• **Choose when:** You must use existing DHCP or share the network

**Disabled:**
• No provisioning network; use virtual media or Assisted Installer only
• BMCs must be reachable on the bare-metal network
• Reserve two IPs on that network for provisioning services
• **Choose for:** Fully static or disconnected flows`,
  // Provisioning network IP family (was PlatformSpecificsStep.jsx:4618)
  bareMetalProvisioningNetworkIPFamily: `Address family for the provisioning network's own addresses.

**What is this:**
Whether the provisioning network uses IPv4 or IPv6. It sets the expected format for the provisioning CIDR, DHCP range, cluster provisioning IP and gateway below.

**When it applies:**
Bare Metal with installer-provisioned infrastructure (IPI). It has no effect on any other platform or install method.

**This is independent of the Networking step's IP Stack Mode:**
The provisioning network is a separate network from the cluster's machine, pod and service networks. The installer only compares the provisioning CIDR against a machine network when the two are the same address family, so an IPv4 provisioning network in an IPv6-only cluster — or the reverse — is valid and is not flagged. Choosing Dual-stack on the Networking step does not change this field.

**Valid values and relationships:**
• IPv4 or IPv6 — **not both.** The provisioning network is a single address family. The installer models \`provisioningNetworkCIDR\`, \`clusterProvisioningIP\`, \`bootstrapProvisioningIP\` and \`provisioningDHCPRange\` as single scalar values — plus \`provisioningNetworkGateway\` where that field exists — unlike \`apiVIPs\`/\`ingressVIPs\`, which it models as lists precisely because those do support dual-stack.
• Every provisioning field below must use the family selected here.

**Important:**
A **Managed** IPv6 provisioning network cannot be larger than a /64 — a dnsmasq limitation enforced by both the installer and the cluster-baremetal-operator. Unmanaged IPv6 networks may be larger. There is no IPv4 prefix-size constraint.

**Example:**
IPv4 — 172.22.0.0/24
IPv6 — fd2e:6f44:5dd8:c956::/64

**Red Hat documentation:**
Provisioning [metal3.io/v1alpha1], §13.1.1 \`.spec\` — "When using IPv6 and in a network managed by the Baremetal IPI solution this cannot be a network larger than a /64."`,
  // Provisioning DHCP range (optional) (was PlatformSpecificsStep.jsx:4708)
  bareMetalProvisioningDHCPRange: `IP address range for DHCP assignments on the provisioning network during bare metal node bootstrapping. Specifies the pool of IP addresses the installer's DHCP server uses when provisioning nodes.

**What this controls:**
When provisioning network mode is Managed, the OpenShift installer runs a DHCP server on the provisioning network that assigns temporary IP addresses to bare metal nodes during the imaging/bootstrap process.

**Format:**
Start IP, end IP (comma-separated, no spaces after comma)

**Requirements:**
• Both IPs must be within the provisioningNetworkCIDR subnet
• Range must have enough addresses for all nodes simultaneously booting (typically: control plane + workers + 1 bootstrap = 7+ addresses minimum for small cluster)
• Must not overlap with clusterProvisioningIP or any static IP assignments
• Must not conflict with other DHCP servers on the network

**When needed:**
• Required when provisioningNetwork = 'Managed' (installer runs DHCP)
• Not used when provisioningNetwork = 'Unmanaged' (you run DHCP) or 'Disabled' (no provisioning network)

**Provisioning network modes:**
• **Managed:** Installer runs DHCP/TFTP, requires this range
• **Unmanaged:** You provide DHCP, omit this field
• **Disabled:** No provisioning network, omit this field

**Recommendations:**
• Leave 10-20 address buffer above your expected node count (allows for retries, failed boots)
• Avoid using the very first IP in subnet (.1) or broadcast address - mid-range IPs are safer
• For a typical 3-control + 3-worker cluster: 10-address range is sufficient

**Example:**
172.22.0.10,172.22.0.254 (245 addresses for large deployments)
172.22.0.50,172.22.0.80 (31 addresses for smaller clusters)`,
  // Provisioning MAC address (optional) (was PlatformSpecificsStep.jsx:4810)
  bareMetalProvisioningMACAddress: `MAC (hardware) address of the network interface on the bootstrap/provisioning host where the OpenShift installer runs provisioning services (DHCP, TFTP, HTTP) during bare metal installation.

**What is this:**
During bare metal IPI installation, the installer needs to serve boot images and configuration files to the nodes being provisioned. It binds these services to a specific network interface on the host where openshift-install runs. This field identifies that interface by its MAC address.

**Format:**
Six colon-separated or hyphen-separated hex octets
• Colon format: AA:BB:CC:DD:EE:FF
• Hyphen format: AA-BB-CC-DD-EE-FF

**When to set:**
• When you have multiple network interfaces and need to specify which one faces the provisioning network
• When provisioningNetwork = 'Managed' or 'Unmanaged' (ignored for 'Disabled')
• Leave blank to let the installer auto-detect based on provisioningNetworkInterface name

**How to find MAC address:**
On the host where you'll run openshift-install:
• Linux: \`ip link show <interface>\` or \`ip addr show <interface>\` (look for \\"link/ether\\")
• Example output: \`link/ether 52:54:00:12:34:56\`

**Relationship to other fields:**
• **provisioningNetworkInterface:** The interface name (e.g., 'eth1') - this field is its MAC address
• **clusterProvisioningIP:** The IP assigned to this interface on the provisioning network

**When to leave blank:**
• Single network interface system - installer auto-detects
• Using provisioningNetworkInterface to specify interface by name instead
• provisioningNetwork = 'Disabled'

**Example:**
52:54:00:ab:cd:ef (typical virtual machine MAC)
00:1a:2b:3c:4d:5e (physical NIC MAC)`,
  // Libvirt URI (optional) (was PlatformSpecificsStep.jsx:4875)
  bareMetalLibvirtURI: `Libvirt connection URI for the bare metal provisioning host.

**What is this:**
Connection string for the libvirt virtualization API on the host where openshift-install runs. Used for managing the bootstrap VM during IPI installation.

**When needed:**
• Remote provisioning host (libvirt running on different machine than openshift-install)
• Non-standard libvirt socket path
• Custom libvirt authentication/TLS

**Format:**
Standard libvirt URI syntax:
• qemu:///system (default local system connection)
• qemu+ssh://user@host/system (remote over SSH)
• qemu+tcp://host/system (remote over TCP)

**How it's used:**
Written to install-config.yaml platform.baremetal.libvirtURI. Installer connects to libvirt to create/manage the bootstrap VM.

**Important:**
⚠️ Default qemu:///system works for most deployments (omit this field)
⚠️ Remote URIs require SSH keys or authentication setup before installation
⚠️ Bootstrap VM is temporary (deleted after cluster bootstraps)

**Default:** qemu:///system (local connection)

**Example:**
qemu+ssh://root@provisioner.example.com/system`,
  // External bridge (optional) (was PlatformSpecificsStep.jsx:4913)
  bareMetalExternalBridge: `External network bridge name for the baremetal network.

**What is this:**
Linux bridge interface name on the provisioning host that connects to the bare-metal network (where cluster nodes communicate).

**When needed:**
• Non-standard bridge name (not baremetal or virbr0)
• Custom network topology with specific bridge naming
• Multiple bridges on provisioning host

**Format:**
Linux bridge interface name (e.g., br0, baremetal, external-br)

**How it's used:**
Written to install-config.yaml platform.baremetal.externalBridge. Installer attaches bootstrap VM to this bridge for bare-metal network access.

**Important:**
⚠️ Bridge must exist on provisioning host before installation
⚠️ Bridge must be connected to the bare-metal network (where API VIP, Ingress VIP reside)
⚠️ Default bridge name is typically 'baremetal' or 'virbr0' - only set if different

**Example:**
br0 (common custom bridge name)
baremetal (typical default)
external-br (descriptive name)`,
  // vSphere folder (⚠️ Deprecated) (was PlatformSpecificsStep.jsx:5040)
  advancedVsphereFolder: `⚠️ **DEPRECATED:** Use failureDomains[].topology.folder instead for multi-zone deployments.

**What this is:**
Absolute VM folder path in vSphere inventory where the installer places OpenShift VMs when using legacy placement (without failure domains).

**Deprecation notice:**
OpenShift documentation (§9.1.5) deprecates global folder/resource pool fields. Modern deployments should use failure domains with per-domain topology settings.

**Legacy behavior (if you must use it):**
• Format: \`/datacenter-name/vm/folder-name\` or \`/datacenter-name/vm/parent/child\`
• Example: \`/Datacenter1/vm/OpenShift\` or \`/DC1/vm/Production/OCP\`
• Leave blank to use datacenter root VM folder

**Why failure domains are better:**
• Multi-zone placement for high availability
• Per-zone folder organization
• Clearer separation of infrastructure by availability zone
• Future-proof for multi-datacenter deployments

**Migration path:**
Switch to 'Use failure domains (recommended)' radio button above and set Topology: Folder for each failure domain instead of using this global field.

**When to use legacy mode:**
Only when you cannot use failure domains (e.g., single cluster deployment with no zone separation needs).`,
  // vSphere resource pool (optional, legacy) (was PlatformSpecificsStep.jsx:5071)
  advancedVsphereResourcePool: `⚠️ **DEPRECATED:** Use Topology: Resource pool per failure domain instead. This legacy field only applies when using legacy single placement mode (not recommended for OpenShift 4.20+).

**What this is:**
Absolute resource pool path in vSphere inventory for CPU/memory resource management of VMs when using legacy placement (without failure domains).

**Deprecation notice:**
OpenShift documentation (§9.1.5) deprecates global folder/resource pool fields. Modern deployments should use failure domains with per-domain topology settings.

**Legacy behavior (if you must use it):**
• Format: \`/datacenter-name/host/cluster-name/Resources/pool-name\`
• Example: \`/Datacenter1/host/Cluster1/Resources/OpenShift-Pool\`
• Leave blank to use cluster's root Resources pool (default)

**What are resource pools:**
vSphere resource pools partition CPU and memory with reservations, limits, and shares. Useful for:
• Guaranteeing resources to OpenShift separate from other workloads
• Preventing resource contention on shared compute clusters
• Enforcing resource quotas or SLAs

**Why failure domains are better:**
• Different resource pools per availability zone
• Independent resource allocation across zones
• Clearer separation for multi-cluster/multi-tenant environments
• Future-proof for complex infrastructure topologies

**Migration path:**
Switch to 'Use failure domains (recommended)' radio button above and set Topology: Resource pool for each failure domain instead of using this global field.

**When to use legacy mode:**
Only when you cannot use failure domains and need basic resource pool assignment for all cluster VMs in a single pool.`,
  // Boot artifacts base URL (was PlatformSpecificsStep.jsx:5113)
  advancedBootArtifactsBaseURL: `Base URL where Agent-based installer boot artifacts are hosted for network boot installation.

**What is this:**
HTTP/HTTPS URL pointing to a directory containing RHCOS boot artifacts (kernel, initramfs, rootfs) that the installer downloads during network-based installation.

**When required:**
• Agent-based installation with **minimal ISO** (not full ISO)
• Network boot (PXE/iPXE) instead of ISO media
• Disconnected/airgap environments hosting artifacts on internal web server

**Why use minimal ISO/network boot:**
• Full ISOs embed all artifacts (~1GB+) - large and slow to distribute
• Minimal ISOs (~100MB) or network boot (PXE) are faster
• Network boot allows centralized artifact management

**Format:**
Complete HTTP or HTTPS URL ending at the directory containing artifacts (do NOT include filenames):
• https://mirror.example.com/openshift/agent-artifacts
• http://192.168.1.100/rhcos-boot

The installer appends filenames:
• agent.x86_64-vmlinuz (kernel)
• agent.x86_64-initrd.img (initramfs)
• agent.x86_64-rootfs.img (root filesystem)

**Setup steps:**
1. Download agent boot artifacts from Red Hat matching your OpenShift version
2. Place artifacts in web-accessible directory on your HTTP server
3. Verify artifacts are downloadable: 'curl <base-url>/agent.x86_64-vmlinuz' should succeed
4. Ensure web server is reachable from network where nodes boot (same subnet or routable)

**When to leave blank:**
When using full ISO (not minimal ISO or network boot)

**Example:**
https://mirror.internal.example.com/ocp-4.14/agent-boot`,
  // Compute hyperthreading (optional) (was PlatformSpecificsStep.jsx:5162)
  advancedComputeHyperthreading: `Enable or disable CPU hyperthreading (simultaneous multithreading / SMT) on worker nodes.

**Default:**
Leave as 'Not set' to use platform defaults (hyperthreading **enabled** on most platforms)

**What is hyperthreading:**
Hyperthreading (Intel) or SMT (AMD) allows a single physical CPU core to run two threads simultaneously, doubling the logical CPU count. A 16-core server with hyperthreading shows 32 vCPUs to OpenShift.

**Benefits (enabled - default):**
• Higher throughput and better CPU utilization
• Most workloads (web apps, databases, microservices) benefit
• ~30-40% more CPU capacity vs disabled

**When to disable:**
1. **Latency-sensitive applications:** Telecom, industrial control, real-time workloads requiring predictable CPU scheduling
2. **High-performance computing (HPC):** Workloads with tight CPU affinity
3. **Security:** Mitigating speculative execution vulnerabilities (Spectre, Meltdown)
4. **Licensing:** Software licensed per logical CPU (disabling halves the count)

**Trade-off:**
Disabling reduces available CPU capacity by ~30-40% (lose half your vCPUs)

**Options:**
• **Enabled** (default): Hyperthreading on
• **Disabled**: Hyperthreading off

**Important:**
Applies to **ALL worker nodes** at install time. Cannot selectively disable per-node in install-config (requires post-install MachineConfig tuning).

**Example:**
Set 'Disabled' for low-latency telco workloads
Leave 'Not set' (enabled) for general clusters`,
  // Control plane hyperthreading (optional) (was PlatformSpecificsStep.jsx:5209)
  advancedControlPlaneHyperthreading: `Enable or disable CPU hyperthreading (simultaneous multithreading / SMT) on control plane nodes.

**Default:**
Leave as 'Not set' to use platform defaults (hyperthreading **enabled** on most platforms)

**What is hyperthreading:**
Hyperthreading (Intel) or SMT (AMD) allows a single physical CPU core to run two threads simultaneously, doubling logical CPU count.

**Control plane workloads:**
Control plane runs etcd (distributed database), Kubernetes API server, scheduler, and controllers - all CPU-intensive services.

**Critical distinction:**
Control plane nodes are **MORE sensitive** to CPU performance than workers because etcd requires consistent low-latency CPU scheduling.

**Why disable on control plane:**

**1. etcd performance:**
etcd is extremely sensitive to CPU latency jitter. Hyperthreading can introduce unpredictable scheduling delays when both threads on a core are busy. Disabling gives etcd exclusive access to physical cores for more consistent latency.

**2. Security:**
Control plane runs privileged infrastructure components. Disabling hyperthreading mitigates speculative execution attacks (Spectre/Meltdown) that can leak secrets between threads on the same core.

**3. Real-time Kubernetes (telco/edge):**
Telco clusters often disable hyperthreading on control plane for 5G/MEC latency guarantees.

**Why keep enabled (default):**
For most clusters, the throughput benefit outweighs the latency penalty. Control plane nodes typically have 8+ physical cores, providing adequate performance even with hyperthreading variability.

**Options:**
• **Enabled** (default): Hyperthreading on
• **Disabled**: Hyperthreading off

**Can you mix?**
Yes - you can disable hyperthreading on control plane while keeping it enabled on workers (common for telco/edge clusters).

**Example:**
Set 'Disabled' for telco/edge with strict latency SLAs
Leave 'Not set' (enabled) for general-purpose clusters`,
  // Baseline capability set (optional) (was PlatformSpecificsStep.jsx:5264)
  advancedBaselineCapabilitySet: `Defines the baseline set of OpenShift capabilities (cluster features) enabled at installation time.

**Default:**
Leave as 'Not set' to use 'vCurrent' (all current-version capabilities enabled)

**What are capabilities:**
OpenShift 4.11+ uses a modular capability system to install minimal clusters (reduced footprint) by excluding optional components. Each capability represents a cluster feature: Console (web UI), Insights (telemetry), Marketplace (OperatorHub), NodeTuning (performance tuning).

**Options:**

**vCurrent (default):**
Enables all capabilities for your OpenShift version (full-featured cluster)

**v4.11 / v4.12 / etc.:**
Freezes capability set to a specific version (version-pinned deployments)

**None:**
Minimal cluster with ONLY core Kubernetes and OpenShift infrastructure (no console, no monitoring, no marketplace)

**When to use minimal (None):**
1. Edge deployments with severe resource constraints (single-node OpenShift on small hardware)
2. Airgap environments where mirroring all images is impractical
3. Security-hardened clusters requiring explicit control over every component
4. Development/testing where full features aren't needed

**Important:**
Starting with 'None' means features like web console and monitoring won't be available until you enable capabilities post-install (requires editing ClusterVersion object and mirroring additional images).

**Benefits of disabling:**
Reduces resource consumption (control plane CPU/memory) and simplifies airgap scenarios (fewer images to mirror).

**Adding individual capabilities:**
Use 'Additional enabled capabilities' field below to add specific capabilities on top of baseline.

**Recommendation:**
Most users should leave 'Not set' (vCurrent) unless you have specific minimal-cluster requirements.

**Example:**
Set 'None' for minimal edge nodes
Leave 'Not set' for normal clusters`,
  // Additional enabled capabilities (optional, comma-separated) (was PlatformSpecificsStep.jsx:5319)
  advancedAdditionalEnabledCapabilities: `List of specific OpenShift capabilities to enable beyond the baseline capability set, allowing fine-grained control over which optional cluster features are installed.

**What are capabilities:**
OpenShift 4.11+ uses a modular capability system where optional components (console, monitoring, marketplace, etc.) can be individually enabled or disabled to reduce cluster footprint and complexity.

**How this works with baseline:**
• **Baseline capability set** defines the starting point (e.g., 'vCurrent' = all capabilities, 'None' = minimal)
• **Additional enabled capabilities** (this field) adds specific capabilities ON TOP of the baseline

**Use cases:**

**Minimal cluster with selective features:**
Set baselineCapabilitySet = 'None', then add only what you need:
• additionalEnabledCapabilities: 'Console, Ingress' (minimal cluster with web UI and ingress routing, but no monitoring/marketplace/etc.)

**Standard cluster minus one feature:**
Set baselineCapabilitySet = 'vCurrent', then use \`capabilities.baselineCapabilitySet: vCurrent\` would enable everything, so this field is typically used WITH minimal baselines.

**Common capability names:**
• **Console** - Web UI dashboard
• **Insights** - Red Hat telemetry and health recommendations
• **Marketplace** - OperatorHub marketplace UI
• **NodeTuning** - Node tuning operator
• **Ingress** - Ingress controller
• **CSISnapshot** - CSI volume snapshotting
• **Storage** - Storage operator
• **Build** - Build controller
• **DeploymentConfig** - DeploymentConfig resources

**Format:**
Comma-separated capability names (case-sensitive): \`Console, Marketplace, Insights\`

**When to use:**
• Edge deployments starting from minimal baseline + specific needs
• Airgap where you want to mirror only specific operator images
• Security-hardened clusters where each capability must be explicitly justified

**When to leave blank:**
• When baselineCapabilitySet = 'vCurrent' (already enables all capabilities)
• When you want exactly the baseline with no additions

**Example:**
Console, Ingress (minimal cluster with UI and routing)
Console, Marketplace, Insights (minimal + marketplace)`,
  // CPU partitioning mode (optional) (was PlatformSpecificsStep.jsx:5381)
  advancedCpuPartitioningMode: `Configures CPU partitioning to isolate cluster infrastructure from application workloads.

**Default:**
Leave as 'Not set' or 'None' for standard clusters

**What is CPU partitioning:**
Reserves a dedicated set of CPU cores for OpenShift infrastructure pods (kubelet, CRI-O, system services) while isolating application pods to separate cores. Prevents infrastructure overhead from interfering with latency-sensitive workloads.

**When to use:**
Required for **real-time workloads** demanding guaranteed CPU access:
• 5G/MEC (mobile edge computing)
• Industrial automation, robotics
• Telco edge Single-Node OpenShift (SNO) where infrastructure and apps share same host

**Options:**

**None (default):**
No CPU partitioning - all workloads share CPUs dynamically (standard behavior)

**AllNodes:**
Enable CPU partitioning on all nodes (or on SNO). Must also configure CPU manager policies and workload partitioning via Performance Add-on Operator post-install.

**How it works:**
When 'AllNodes' is set:
• OpenShift reserves CPUs for infrastructure (typically cores 0-1 on small nodes, 0-3 on larger nodes)
• App pods scheduled only on remaining 'isolated' cores using cgroups and CPU affinity
• You configure exact core split via Performance Profile or PerformanceAddon Operator after installation

**Prerequisites:**
1. **Sufficient cores:** Minimum 4 cores for SNO with partitioning (2 for infra, 2 for apps; more recommended)
2. **Hyperthreading:** Often disabled for predictable latency (see hyperthreading fields)
3. **Post-install config:** Must configure workload partitioning annotations and CPU manager policies

**Critical:**
⚠️ Setting this alone doesn't partition CPUs - it signals intent in install-config
⚠️ Actual partitioning requires post-install MachineConfig, Performance Add-on, and workload annotations
⚠️ This is **ADVANCED** configuration for telco/edge/real-time use cases

**Recommendation:**
Do not set unless you understand workload partitioning and have specific low-latency requirements.

**Example:**
Set 'AllNodes' for telco vRAN Single-Node OpenShift
Leave 'None' for general clusters`,
  // Feature set (optional) (was PlatformSpecificsStep.jsx:5440)
  advancedFeatureSet: `Enables pre-packaged feature gate sets for tech preview or latency-sensitive workloads.

**Default:**
Leave as 'Not set' for standard production clusters

**What is a feature set:**
OpenShift feature gates control access to features not enabled by default. Feature sets bundle multiple related feature gates for specific use cases without manually configuring each gate.

**When needed:**
• **Technology previews:** Test upcoming features in non-production environments
• **Custom features:** Enable/disable specific gates for specialized use cases
• **Latency mitigation:** Optimize for real-time workloads (telco, 5G, industrial)

**Options:**

**TechPreviewNoUpgrade:**
Enables all Technology Preview features. Useful for testing new capabilities before general availability.
⚠️ Cannot upgrade clusters with this set - requires clean reinstall when upgrading OpenShift
⚠️ Not supported in production

**CustomNoUpgrade:**
Allows manual selection of individual feature gates via 'featureGates' field (shows below when selected).
Use for enabling/disabling specific experimental or deprecated features.
⚠️ Cannot upgrade clusters with custom gates - requires clean reinstall

**LatencyMitigating:**
Optimizes cluster for low-latency workloads by reducing kubelet update frequency and API server coordination overhead.
Designed for telco/edge deployments (5G RAN, MEC) where consistent sub-millisecond latency matters.
✅ Supports cluster upgrades (unlike tech preview/custom sets)

**How it's used:**
Written to install-config.yaml as 'featureSet: TechPreviewNoUpgrade'. Controls which feature gates are enabled cluster-wide at installation time.

**Important:**
⚠️ TechPreview and Custom feature sets prevent upgrades - cluster must be reinstalled to upgrade OpenShift
⚠️ Tech preview features may be unstable, incomplete, or removed in future releases
⚠️ LatencyMitigating is production-supported but only needed for latency-critical use cases

**Example:**
Set 'TechPreviewNoUpgrade' to test upcoming features in lab environment
Set 'LatencyMitigating' for telco vRAN Single-Node OpenShift with real-time workloads
Leave 'Not set' for standard production clusters`,
};

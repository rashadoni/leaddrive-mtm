import { toRouteContactListItem } from "../../src/services/route-contact-list"

describe("Route Field contact list projection", () => {
  it("keeps only the v2 card fields and workplace phone", () => {
    const item = toRouteContactListItem({
      id: "contact-1",
      name: "Dr. Field",
      specialty: "Cardiology",
      type: "DOCTOR",
      category: "A",
      phone: "+994 50 must-not-project",
      email: "must-not-project@example.test",
      fieldPotentials: [{ value: 100 }],
      workplace: { name: "Clinic A", phone: "+994 12 111 11 11", address: "must-not-project" },
    })

    expect(item).toEqual({
      id: "contact-1",
      name: "Dr. Field",
      specialty: "Cardiology",
      type: "DOCTOR",
      category: "A",
      workplace: "Clinic A",
      phone: "+994 12 111 11 11",
      waiting: false,
    })
    expect(JSON.stringify(item)).not.toContain("must-not-project")
    expect(JSON.stringify(item)).not.toContain("must-not-project@example.test")
    expect(item).not.toHaveProperty("fieldPotentials")
  })

  // CRM 2026-12-29: a doctor the agent added and no manager has checked yet — visited all the same.
  it("marks a doctor that waits for the manager, and only on the server's word", () => {
    expect(toRouteContactListItem({ id: "c", name: "Dr", waiting: true }).waiting).toBe(true)
    expect(toRouteContactListItem({ id: "c", name: "Dr", waiting: "yes" }).waiting).toBe(false)
    expect(toRouteContactListItem({ id: "c", name: "Dr" }).waiting).toBe(false)
  })
})

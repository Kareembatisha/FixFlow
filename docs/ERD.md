# FixFlow - Database design (ERD)

GitHub draws the diagram below by itself (Mermaid). To get an image for the README or a CV
portfolio, paste the block into <https://mermaid.live> and export it as PNG/SVG.

```mermaid
erDiagram
    USERS ||--o{ SERVICE_REQUESTS : "creates (customer)"
    USERS ||--o{ SERVICE_REQUESTS : "reviews (reviewedBy)"
    SERVICE_TYPES ||--o{ SERVICE_REQUESTS : "classifies"
    SERVICE_REQUESTS ||--o| WORK_ORDERS : "is executed by"
    USERS ||--o{ WORK_ORDERS : "works on (technician)"
    USERS ||--o{ WORK_ORDERS : "assigns (assignedBy)"
    USERS ||--o{ WORK_ORDERS : "approves (approvedBy)"
    WORK_ORDERS ||--o{ WORK_LOGS : "has notes"
    WORK_ORDERS ||--o{ ATTACHMENTS : "has photos"
    USERS ||--o{ WORK_LOGS : "writes"
    USERS ||--o{ ATTACHMENTS : "uploads"
    SERVICE_REQUESTS ||--o{ STATUS_HISTORY : "timeline (entityId)"
    USERS ||--o{ STATUS_HISTORY : "changed by"

    USERS {
        uuid id PK
        varchar fullName
        varchar email UK
        varchar passwordHash "bcrypt, never returned"
        varchar phone
        enum role "customer | technician | supervisor | admin"
        boolean isActive
        timestamp createdAt
        timestamp updatedAt
    }
    SERVICE_TYPES {
        uuid id PK
        varchar name
        text description
        boolean isActive
    }
    SERVICE_REQUESTS {
        uuid id PK
        varchar code "readable number from a DB sequence"
        uuid customerId FK
        uuid serviceTypeId FK
        varchar title
        text description
        varchar address
        varchar contactPhone
        enum priority "low | medium | high | urgent"
        enum status "new .. completed | cancelled"
        timestamp preferredDate
        uuid reviewedById FK
        timestamp reviewedAt
        text cancelReason
        timestamp createdAt
    }
    WORK_ORDERS {
        uuid id PK
        uuid serviceRequestId FK "one work order per request"
        uuid technicianId FK
        uuid assignedById FK
        timestamp scheduledAt
        timestamp startedAt
        timestamp submittedAt
        timestamp completedAt
        text summary
        uuid approvedById FK
    }
    WORK_LOGS {
        uuid id PK
        uuid workOrderId FK
        uuid authorId FK
        text note
        timestamp createdAt
    }
    ATTACHMENTS {
        uuid id PK
        uuid workOrderId FK
        uuid uploadedById FK
        varchar originalName
        varchar storedName "UUID on disk, never sent to the client"
        varchar mimeType
        int size
        enum category "before | after | other"
    }
    STATUS_HISTORY {
        uuid id PK
        varchar entityType
        uuid entityId
        enum oldStatus "null for the first row"
        enum newStatus
        uuid changedById FK
        text reason
        timestamp createdAt
    }
```

## Why it looks like this

- **`SERVICE_REQUESTS` and `WORK_ORDERS` are separate.** The request is what the customer asked for;
  the work order is what the technician did about it. Each has its own owner, timestamps and rules,
  and the request can exist (and be cancelled) before any technician is involved.
- **`STATUS_HISTORY` is append-only.** Every status change writes one row in the same transaction,
  so the Timeline can always answer "who changed it, when, and why".
- **Indexes** are on what the lists filter and sort by: `(status, createdAt)`, `customerId`,
  `priority`, `createdAt` on requests, `technicianId` on work orders, and `workOrderId` on notes
  and photos.
- **Photos keep two names.** `originalName` is shown to people; `storedName` (a UUID) is the file on
  disk and is never exposed, so a user-supplied name can never reach the file system.
